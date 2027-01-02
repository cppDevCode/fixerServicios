import { createHash, randomBytes } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { esPersistenciaPostgresActiva } from '../config/database';
import { IPrestador } from '../interfaces/prestador.interface';
import { ITokenSeguridadRepository } from '../interfaces/tokenSeguridad.interface';
import { IUbicacion } from '../interfaces/ubicacion.interface';
import {
    ESTADOS_USUARIO_VALIDOS,
    EstadoUsuario,
    IActualizarUsuarioPayload,
    IUsuario,
    IUsuarioPublico,
    ROLES_USUARIO_VALIDOS,
    RolUsuario,
} from '../interfaces/usuario.interface';
import {
    tokenSeguridadPostgresRepositorySingleton,
    tokenSeguridadRepositorySingleton,
} from '../repository/tokenSeguridad.repository';
import {
    PrismaUbicacionRepository,
    UbicacionRepository,
    ubicacionPostgresRepositorySingleton,
    ubicacionRepositorySingleton,
} from '../repository/ubicacion.repository';
import {
    derivarEstadoUsuario,
    IDatosUbicacionBusqueda,
    IUsuarioRepository,
    usuarioPostgresRepositorySingleton,
    usuarioRepositorySingleton,
} from '../repository/usuario.repository';
import { DatosCrearPrestador, PrestadorService } from './prestador.service';
import { EmailService, emailServiceSingleton } from './email.service';
import { jwtServiceSingleton } from './jwt.service';
import {
    OtpService,
    otpServiceSingleton,
    PropositoOtp,
} from './otp.service';
import { compararPassword, hashearPassword } from './password.service';

export const MAX_INTENTOS_FALLIDOS_PASSWORD = 3;
export const DURACION_BLOQUEO_MS = 30 * 60 * 1000; // 30 minutos
export const VENTANA_REENVIO_OTP_MS = 30 * 60 * 1000; // 30 minutos
export const ESPERA_MINIMA_REENVIO_OTP_MS = 60 * 1000; // 60 segundos
export const DURACION_RESET_PASSWORD_MS = 30 * 60 * 1000; // 30 minutos
export const ESPERA_MINIMA_RECUPERACION_PASSWORD_MS = 60 * 1000; // 60 segundos

const FRONTEND_URL_FALLBACK = 'http://localhost:5173';
const MENSAJE_OTP_GENERICO = 'Código de verificación inválido o expirado';
const MENSAJE_REENVIO_GENERICO =
    'Si existe una verificación pendiente, enviamos un nuevo código a tu correo';
const MENSAJE_RECUPERACION_GENERICO =
    'Si el correo está registrado, enviamos un enlace para restablecer tu contraseña';
const MENSAJE_TOKEN_RESET_INVALIDO =
    'El enlace de restablecimiento es inválido o ha expirado';

export class ErrorValidacionUsuario extends Error {
    public readonly statusCode = 400;

    constructor(message: string) {
        super(message);
        this.name = 'ErrorValidacionUsuario';
    }
}

export class ErrorCredencialesInvalidas extends Error {
    public readonly statusCode = 401;

    constructor(
        message: string,
        public readonly intentosRestantes?: number
    ) {
        super(message);
        this.name = 'ErrorCredencialesInvalidas';
    }
}

export class ErrorCuentaBloqueada extends Error {
    public readonly statusCode = 423;

    constructor(
        message: string,
        public readonly bloqueadoHasta: string,
        public readonly minutosRestantes: number
    ) {
        super(message);
        this.name = 'ErrorCuentaBloqueada';
    }
}

export class ErrorDemasiadosIntentosOtp extends Error {
    public readonly statusCode = 429;

    constructor(
        message: string,
        public readonly segundosRestantes: number
    ) {
        super(message);
        this.name = 'ErrorDemasiadosIntentosOtp';
    }
}

export class ErrorEnvioCorreoOtp extends Error {
    public readonly statusCode = 503;

    constructor(
        message: string = 'No se pudo enviar el código de verificación por correo. Intentá nuevamente más tarde.'
    ) {
        super(message);
        this.name = 'ErrorEnvioCorreoOtp';
    }
}

const normalizarTexto = (texto: string): string => {
    return texto
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
};

export class UsuarioService {
    private readonly repoExplicitamenteInyectado: boolean;
    private readonly ubicacionRepoExplicitamenteInyectado: boolean;
    private readonly tokenSeguridadRepoExplicitamenteInyectado: boolean;

    constructor(
        private readonly repo: IUsuarioRepository = usuarioRepositorySingleton,
        private readonly ubicacionRepo: UbicacionRepository = ubicacionRepositorySingleton,
        private readonly otpService: OtpService = otpServiceSingleton,
        private readonly emailService: EmailService = emailServiceSingleton,
        private readonly tokenSeguridadRepo: ITokenSeguridadRepository = tokenSeguridadRepositorySingleton,
        private readonly postgresRepo: IUsuarioRepository = usuarioPostgresRepositorySingleton,
        private readonly ubicacionPostgresRepo: PrismaUbicacionRepository = ubicacionPostgresRepositorySingleton,
        private readonly tokenSeguridadPostgresRepo: ITokenSeguridadRepository = tokenSeguridadPostgresRepositorySingleton
    ) {
        this.repoExplicitamenteInyectado = repo !== usuarioRepositorySingleton;
        this.ubicacionRepoExplicitamenteInyectado =
            ubicacionRepo !== ubicacionRepositorySingleton;
        this.tokenSeguridadRepoExplicitamenteInyectado =
            tokenSeguridadRepo !== tokenSeguridadRepositorySingleton;
    }

    private obtenerRepo(): IUsuarioRepository {
        if (this.repoExplicitamenteInyectado) {
            return this.repo;
        }
        return esPersistenciaPostgresActiva() ? this.postgresRepo : this.repo;
    }

    private obtenerTokenSeguridadRepo(): ITokenSeguridadRepository {
        if (this.tokenSeguridadRepoExplicitamenteInyectado) {
            return this.tokenSeguridadRepo;
        }
        return esPersistenciaPostgresActiva()
            ? this.tokenSeguridadPostgresRepo
            : this.tokenSeguridadRepo;
    }

    private async buscarUbicacionPorId(
        id: number
    ): Promise<IUbicacion | undefined> {
        if (this.ubicacionRepoExplicitamenteInyectado) {
            return this.ubicacionRepo.findById(id);
        }
        if (
            !this.repoExplicitamenteInyectado &&
            esPersistenciaPostgresActiva()
        ) {
            return this.ubicacionPostgresRepo.findById(id);
        }
        return this.obtenerRepo().findUbicacionById(id);
    }

    private async buscarOCrearUbicacion(
        datos: IDatosUbicacionBusqueda
    ): Promise<IUbicacion> {
        if (this.ubicacionRepoExplicitamenteInyectado) {
            return this.ubicacionRepo.findOrCreate(datos);
        }
        if (
            !this.repoExplicitamenteInyectado &&
            esPersistenciaPostgresActiva()
        ) {
            return this.ubicacionPostgresRepo.findOrCreate(datos);
        }
        return this.obtenerRepo().findOrCreateUbicacion(datos);
    }

    private validarDatosRegistro(data: Omit<IUsuario, 'id' | 'createdAt'>) {
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(data.email)) {
            throw new Error('Formato de email inválido');
        }

        if (!data.passwordHash || data.passwordHash.length < 6) {
            throw new Error('La contraseña debe tener al menos 6 caracteres');
        }

        if (!data.respuestaSecretaHash || data.respuestaSecretaHash.trim() === '') {
            throw new Error('La respuesta secreta es obligatoria');
        }
    }

    private async proyectarPublico(
        usuario: IUsuario,
        ubicacionesMapa?: Map<number, IUbicacion>,
        ahoraMs: number = Date.now()
    ): Promise<IUsuarioPublico> {
        const {
            passwordHash: _passwordHash,
            respuestaSecretaHash: _respuestaSecretaHash,
            intentosFallidosPassword: _intentosFallidosPassword,
            ...datosPublicos
        } = usuario;
        void _passwordHash;
        void _respuestaSecretaHash;
        void _intentosFallidosPassword;

        let ubicacion: IUbicacion | undefined;
        if (usuario.ubicacionId !== undefined) {
            ubicacion = ubicacionesMapa
                ? ubicacionesMapa.get(usuario.ubicacionId)
                : await this.buscarUbicacionPorId(usuario.ubicacionId);
        }

        const bloqueoVigente =
            datosPublicos.bloqueadoHasta &&
            new Date(datosPublicos.bloqueadoHasta).getTime() > ahoraMs
                ? datosPublicos.bloqueadoHasta
                : undefined;

        const estado = derivarEstadoUsuario(usuario, ahoraMs);

        return {
            ...datosPublicos,
            estado,
            bloqueadoHasta: bloqueoVigente,
            ...(ubicacion
                ? {
                      ubicacion,
                      codigoPostal: ubicacion.codigoPostal,
                      radio: ubicacion.radio,
                  }
                : {}),
        };
    }

    private verificarBloqueoActivo(user: IUsuario, ahoraMs: number): boolean {
        if (!user.bloqueadoHasta) {
            return false;
        }
        const hastaMs = new Date(user.bloqueadoHasta).getTime();
        if (Number.isFinite(hastaMs) && ahoraMs < hastaMs) {
            const minutosRestantes = Math.max(
                1,
                Math.ceil((hastaMs - ahoraMs) / 60000)
            );
            throw new ErrorCuentaBloqueada(
                `Tu cuenta está bloqueada por múltiples intentos fallidos. Intentá nuevamente en ${minutosRestantes} ${
                    minutosRestantes === 1 ? 'minuto' : 'minutos'
                }.`,
                user.bloqueadoHasta,
                minutosRestantes
            );
        }
        return true; // Existía un bloqueo pero ya expiró
    }

    async listarUsuarios(
        page: number = 1,
        limit: number = 10,
        search: string = '',
        filtrosExtra?: {
            rol?: string;
            estado?: string;
            ahora?: Date;
        }
    ) {
        const pageNormalizada = Math.max(1, Math.trunc(page) || 1);
        const limitNormalizado = Math.max(1, Math.trunc(limit) || 10);
        const searchLimpio = typeof search === 'string' ? search.trim() : '';

        let rolValidado: RolUsuario | undefined;
        if (filtrosExtra?.rol !== undefined && filtrosExtra.rol.trim() !== '') {
            const rolNormalizado = filtrosExtra.rol.trim().toUpperCase();
            if (!ROLES_USUARIO_VALIDOS.includes(rolNormalizado as RolUsuario)) {
                throw new ErrorValidacionUsuario(
                    `Rol inválido. Valores permitidos: ${ROLES_USUARIO_VALIDOS.join(', ')}`
                );
            }
            rolValidado = rolNormalizado as RolUsuario;
        }

        let estadoValidado: EstadoUsuario | undefined;
        if (
            filtrosExtra?.estado !== undefined &&
            filtrosExtra.estado.trim() !== ''
        ) {
            const estadoNormalizado = filtrosExtra.estado.trim().toUpperCase();
            if (
                !ESTADOS_USUARIO_VALIDOS.includes(
                    estadoNormalizado as EstadoUsuario
                )
            ) {
                throw new ErrorValidacionUsuario(
                    `Estado inválido. Valores permitidos: ${ESTADOS_USUARIO_VALIDOS.join(', ')}`
                );
            }
            estadoValidado = estadoNormalizado as EstadoUsuario;
        }

        const ahora = filtrosExtra?.ahora ?? new Date();
        const repo = this.obtenerRepo();
        const { usuarios, total } = await repo.findPaginado({
            page: pageNormalizada,
            limit: limitNormalizado,
            ...(searchLimpio ? { search: searchLimpio } : {}),
            ...(rolValidado ? { rol: rolValidado } : {}),
            ...(estadoValidado ? { estado: estadoValidado } : {}),
            ahora,
        });

        const ubicaciones =
            usuarios.length > 0 ? await repo.findAllUbicaciones() : [];
        const ubicacionesMapa = new Map<number, IUbicacion>(
            ubicaciones.map((ub) => [ub.id, ub])
        );

        const ahoraMs = ahora.getTime();
        const items = await Promise.all(
            usuarios.map((u) =>
                this.proyectarPublico(u, ubicacionesMapa, ahoraMs)
            )
        );

        return {
            items,
            meta: {
                page: pageNormalizada,
                limit: limitNormalizado,
                total,
                totalPages: Math.ceil(total / limitNormalizado) || 1,
            },
        };
    }

    async obtenerUsuarioPorId(id: number): Promise<IUsuarioPublico> {
        const usuario = await this.obtenerRepo().findById(id);
        if (!usuario) throw new Error('Usuario no encontrado');
        return this.proyectarPublico(usuario);
    }

    async actualizarUsuario(
        id: number,
        data: IActualizarUsuarioPayload
    ): Promise<IUsuarioPublico> {
        const repo = this.obtenerRepo();
        const actual = await repo.findById(id);
        if (!actual) throw new Error('Usuario no encontrado');

        const {
            nombre,
            apellido,
            email,
            telefono,
            fechaNacimiento,
            ubicacionId,
            codigoPostal,
            radio,
            provincia,
            localidad,
        } = data;

        if (email) {
            const existing = await repo.findByEmail(email);
            if (existing && existing.id !== id) {
                throw new Error('El email ya está en uso por otro usuario');
            }
        }

        let ubicacionIdActualizada = ubicacionId ?? actual.ubicacionId;
        const tieneCambioGeo =
            codigoPostal !== undefined ||
            radio !== undefined ||
            provincia !== undefined ||
            localidad !== undefined;

        if (tieneCambioGeo) {
            const radioNumerico =
                radio !== undefined && Number.isFinite(Number(radio)) && Number(radio) > 0
                    ? Number(radio)
                    : undefined;

            if (ubicacionIdActualizada !== undefined) {
                const existente = await this.buscarUbicacionPorId(
                    ubicacionIdActualizada
                );
                if (existente) {
                    const nuevaUbicacion = await this.buscarOCrearUbicacion({
                        pais: existente.pais,
                        provincia: provincia ?? existente.provincia,
                        localidad: localidad ?? existente.localidad,
                        codigoPostal: codigoPostal ?? existente.codigoPostal,
                        radio: radioNumerico ?? existente.radio,
                    });
                    ubicacionIdActualizada = nuevaUbicacion.id;
                }
            } else {
                const nuevaUbicacion = await this.buscarOCrearUbicacion({
                    provincia,
                    localidad,
                    codigoPostal,
                    radio: radioNumerico,
                });
                ubicacionIdActualizada = nuevaUbicacion.id;
            }
        }

        const datosActualizacion: Partial<Omit<IUsuario, 'id' | 'createdAt'>> = {};
        if (nombre !== undefined) datosActualizacion.nombre = nombre;
        if (apellido !== undefined) datosActualizacion.apellido = apellido;
        if (email !== undefined) datosActualizacion.email = email;
        if (telefono !== undefined) datosActualizacion.telefono = telefono;
        if (fechaNacimiento !== undefined) {
            datosActualizacion.fechaNacimiento = fechaNacimiento;
        }
        if (tieneCambioGeo) {
            if (ubicacionIdActualizada !== undefined) {
                datosActualizacion.ubicacionId = ubicacionIdActualizada;
            }
        } else if (ubicacionId !== undefined) {
            datosActualizacion.ubicacionId = ubicacionId;
        }

        let updated: IUsuario | null;
        try {
            updated = await repo.update(id, datosActualizacion);
        } catch (error: unknown) {
            if (
                error instanceof Prisma.PrismaClientKnownRequestError &&
                error.code === 'P2002'
            ) {
                throw new Error('El email ya está en uso por otro usuario');
            }
            throw error;
        }
        if (!updated) throw new Error('Usuario no encontrado');

        return this.proyectarPublico(updated);
    }

    async validarPrecondicionesRegistro(
        data: Omit<IUsuario, 'id' | 'createdAt'>
    ): Promise<void> {
        this.validarDatosRegistro(data);

        const repo = this.obtenerRepo();
        const existing = await repo.findByEmail(data.email);
        if (existing) {
            throw new Error('El email ya está registrado');
        }

        if (data.ubicacionId !== undefined) {
            const ubicacionExiste = await this.buscarUbicacionPorId(
                data.ubicacionId
            );
            if (!ubicacionExiste) {
                throw new Error(
                    `La ubicación con id ${data.ubicacionId} no existe`
                );
            }
        }
    }

    async crearUsuario(
        data: Omit<IUsuario, 'id' | 'createdAt'>
    ): Promise<IUsuarioPublico> {
        await this.validarPrecondicionesRegistro(data);

        const repo = this.obtenerRepo();
        const passwordHash = await hashearPassword(data.passwordHash);
        let creado: IUsuario;
        try {
            creado = await repo.create({
                ...data,
                passwordHash,
                emailVerificado: false,
            });
        } catch (error: unknown) {
            if (
                error instanceof Prisma.PrismaClientKnownRequestError &&
                error.code === 'P2002'
            ) {
                throw new Error('El email ya está registrado');
            }
            throw error;
        }
        return this.proyectarPublico(creado);
    }

    async registrarUsuarioConOtp(
        data: Omit<IUsuario, 'id' | 'createdAt'>,
        ahoraMs: number = Date.now()
    ): Promise<{
        usuario: IUsuarioPublico;
        requiereOtp: true;
        proposito: 'REGISTRO';
        correoEnviado: boolean;
    }> {
        const usuario = await this.crearUsuario(data);
        const ahora = new Date(ahoraMs);
        const { codigo } = await this.otpService.generar(
            usuario.id,
            'REGISTRO',
            ahora
        );

        let correoEnviado = true;
        try {
            await this.emailService.enviarCodigoOtp({
                destinatario: usuario.email,
                nombre: usuario.nombre,
                codigo,
                proposito: 'REGISTRO',
                minutosValidez: 10,
            });
        } catch {
            correoEnviado = false;
        }

        return {
            usuario,
            requiereOtp: true,
            proposito: 'REGISTRO',
            correoEnviado,
        };
    }

    async registrarPrestadorConOtp(
        datosPrestador: DatosCrearPrestador,
        data: Omit<IUsuario, 'id' | 'createdAt'>,
        prestadorService: PrestadorService = new PrestadorService(),
        ahoraMs: number = Date.now()
    ): Promise<{
        usuario: IUsuarioPublico;
        prestador: IPrestador;
        requiereOtp: true;
        proposito: 'REGISTRO';
        correoEnviado: boolean;
    }> {
        await this.validarPrecondicionesRegistro(data);
        const passwordHash = await hashearPassword(data.passwordHash);

        let prestador: IPrestador;
        let usuarioEntidad: IUsuario;
        try {
            const resultado = await prestadorService.crearConUsuarioEnBd(
                datosPrestador,
                {
                    email: data.email.trim(),
                    passwordHash,
                    emailVerificado: false,
                    debeCambiarPassword: Boolean(data.debeCambiarPassword),
                    preguntaSecreta: data.preguntaSecreta,
                    respuestaSecretaHash: data.respuestaSecretaHash,
                }
            );
            prestador = resultado.prestador;
            usuarioEntidad = resultado.usuario;
        } catch (error: unknown) {
            if (
                error instanceof Prisma.PrismaClientKnownRequestError &&
                error.code === 'P2002'
            ) {
                throw new Error('El email ya está registrado');
            }
            throw error;
        }

        const usuario = await this.proyectarPublico(usuarioEntidad);
        const ahora = new Date(ahoraMs);
        const { codigo } = await this.otpService.generar(
            usuario.id,
            'REGISTRO',
            ahora
        );

        let correoEnviado = true;
        try {
            await this.emailService.enviarCodigoOtp({
                destinatario: usuario.email,
                nombre: usuario.nombre,
                codigo,
                proposito: 'REGISTRO',
                minutosValidez: 10,
            });
        } catch {
            correoEnviado = false;
        }

        return {
            usuario,
            prestador,
            requiereOtp: true,
            proposito: 'REGISTRO',
            correoEnviado,
        };
    }

    private async emitirSesionUsuario(user: IUsuario) {
        let prestadorId: number | null = user.prestadorId ?? null;

        if (user.rol === 'PRESTADOR' && !prestadorId) {
            try {
                const prestadorService = new PrestadorService();
                const prestadores = esPersistenciaPostgresActiva()
                    ? await prestadorService.listarEnBd({
                          limit: 100,
                          search: user.nombre,
                      })
                    : prestadorService.listar({
                          limit: 100,
                          search: user.nombre,
                      });

                const prestadorEncontrado = prestadores.datos.find(
                    (p) =>
                        normalizarTexto(p.nombre.trim()) ===
                            normalizarTexto(user.nombre.trim()) &&
                        normalizarTexto(p.apellido.trim()) ===
                            normalizarTexto(user.apellido.trim())
                );

                if (prestadorEncontrado) {
                    prestadorId = prestadorEncontrado.id;
                }
            } catch (error) {
                console.error('Error al buscar prestador:', error);
            }
        }

        const debeCambiarPassword = Boolean(user.debeCambiarPassword);
        const token = jwtServiceSingleton.firmarToken({
            id: user.id,
            email: user.email,
            rol: user.rol,
            ...(prestadorId !== null ? { prestadorId } : {}),
            debeCambiarPassword,
        });

        return {
            token,
            usuario: {
                id: user.id,
                nombre: user.nombre,
                apellido: user.apellido,
                email: user.email,
                rol: user.rol,
                prestadorId,
                debeCambiarPassword,
            },
        };
    }

    async login(
        email: string,
        passwordPlana: string,
        ahoraMs: number = Date.now()
    ) {
        const repo = this.obtenerRepo();
        const user = await repo.findByEmail(email);

        if (!user) {
            throw new Error('Credenciales inválidas');
        }

        const bloqueoExpirado = this.verificarBloqueoActivo(user, ahoraMs);
        if (bloqueoExpirado) {
            await repo.update(user.id, {
                intentosFallidosPassword: 0,
                bloqueadoHasta: undefined,
            });
        }

        const passwordValida = await compararPassword(
            passwordPlana,
            user.passwordHash
        );
        if (!passwordValida) {
            throw new Error('Credenciales inválidas');
        }

        const ahora = new Date(ahoraMs);
        const { codigo } = await this.otpService.generar(
            user.id,
            'LOGIN',
            ahora
        );

        try {
            await this.emailService.enviarCodigoOtp({
                destinatario: user.email,
                nombre: user.nombre,
                codigo,
                proposito: 'LOGIN',
                minutosValidez: 10,
            });
        } catch {
            throw new ErrorEnvioCorreoOtp();
        }

        return {
            requiereOtp: true,
            email: user.email,
            proposito: 'LOGIN' as const,
        };
    }

    async verificarOtp(
        email: string,
        codigo: string,
        proposito: PropositoOtp,
        ahoraMs: number = Date.now()
    ) {
        const repo = this.obtenerRepo();
        const user = await repo.findByEmail(email);

        if (!user) {
            throw new ErrorCredencialesInvalidas(MENSAJE_OTP_GENERICO);
        }

        const bloqueoExpirado = this.verificarBloqueoActivo(user, ahoraMs);
        if (bloqueoExpirado) {
            await repo.update(user.id, {
                intentosFallidosPassword: 0,
                bloqueadoHasta: undefined,
            });
        }

        const resultado = await this.otpService.verificar(
            user.id,
            proposito,
            codigo,
            new Date(ahoraMs)
        );

        if (!resultado.valido) {
            if (resultado.motivo === 'NO_EXISTE') {
                throw new ErrorCredencialesInvalidas(MENSAJE_OTP_GENERICO);
            }

            throw new ErrorCredencialesInvalidas(
                resultado.mensaje,
                resultado.intentosRestantes
            );
        }

        await repo.update(user.id, { emailVerificado: true });

        return this.emitirSesionUsuario(user);
    }

    async reenviarOtp(
        email: string,
        proposito: PropositoOtp,
        ahoraMs: number = Date.now()
    ): Promise<{ mensaje: string }> {
        const repo = this.obtenerRepo();
        const user = await repo.findByEmail(email);

        if (!user) {
            return { mensaje: MENSAJE_REENVIO_GENERICO };
        }

        const bloqueoExpirado = this.verificarBloqueoActivo(user, ahoraMs);
        if (bloqueoExpirado) {
            await repo.update(user.id, {
                intentosFallidosPassword: 0,
                bloqueadoHasta: undefined,
            });
        }

        const ultimoToken = await this.otpService.obtenerUltimoToken(
            user.id,
            proposito
        );

        if (!ultimoToken || ultimoToken.usadoEn !== null) {
            return { mensaje: MENSAJE_REENVIO_GENERICO };
        }

        const transcurridoMs = ahoraMs - ultimoToken.createdAt.getTime();
        if (transcurridoMs > VENTANA_REENVIO_OTP_MS) {
            return { mensaje: MENSAJE_REENVIO_GENERICO };
        }

        if (transcurridoMs < ESPERA_MINIMA_REENVIO_OTP_MS) {
            const segundosRestantes = Math.max(
                1,
                Math.ceil(
                    (ESPERA_MINIMA_REENVIO_OTP_MS -
                        Math.max(0, transcurridoMs)) /
                        1000
                )
            );
            throw new ErrorDemasiadosIntentosOtp(
                `Debés esperar ${segundosRestantes} ${
                    segundosRestantes === 1 ? 'segundo' : 'segundos'
                } antes de solicitar un nuevo código.`,
                segundosRestantes
            );
        }

        const ahora = new Date(ahoraMs);
        const { codigo } = await this.otpService.generar(
            user.id,
            proposito,
            ahora
        );

        try {
            await this.emailService.enviarCodigoOtp({
                destinatario: user.email,
                nombre: user.nombre,
                codigo,
                proposito,
                minutosValidez: 10,
            });
        } catch {
            throw new ErrorEnvioCorreoOtp();
        }

        return { mensaje: MENSAJE_REENVIO_GENERICO };
    }

    async cambiarPasswordAutenticado(
        id: number,
        datos: {
            passwordActual: string;
            nuevaPassword: string;
            confirmarPassword: string;
            preguntaSecreta?: string;
            respuestaSecreta?: string;
        },
        ahoraMs: number = Date.now()
    ): Promise<{ mensaje: string }> {
        const {
            passwordActual,
            nuevaPassword,
            confirmarPassword,
            preguntaSecreta,
            respuestaSecreta,
        } = datos;

        if (!passwordActual || !nuevaPassword || !confirmarPassword) {
            throw new ErrorValidacionUsuario(
                'Debés completar la contraseña actual, la nueva contraseña y su confirmación'
            );
        }

        if (nuevaPassword.length < 6) {
            throw new ErrorValidacionUsuario(
                'La nueva contraseña debe tener al menos 6 caracteres'
            );
        }

        if (nuevaPassword !== confirmarPassword) {
            throw new ErrorValidacionUsuario(
                'La nueva contraseña y su confirmación no coinciden'
            );
        }

        const repo = this.obtenerRepo();
        const user = await repo.findById(id);
        if (!user) {
            throw new Error('Usuario no encontrado');
        }

        const bloqueoExpirado = this.verificarBloqueoActivo(user, ahoraMs);
        const intentosPrevios = bloqueoExpirado
            ? 0
            : (user.intentosFallidosPassword ?? 0);

        const requierePreguntaSecreta = Boolean(user.debeCambiarPassword);
        const preguntaLimpia =
            typeof preguntaSecreta === 'string' ? preguntaSecreta.trim() : '';
        const respuestaLimpia =
            typeof respuestaSecreta === 'string' ? respuestaSecreta.trim() : '';

        if (requierePreguntaSecreta) {
            if (!preguntaLimpia) {
                throw new ErrorValidacionUsuario(
                    'Debés seleccionar una pregunta secreta de recuperación'
                );
            }
            if (!respuestaLimpia) {
                throw new ErrorValidacionUsuario(
                    'La respuesta secreta es obligatoria'
                );
            }
        }

        const passwordActualValida = await compararPassword(
            passwordActual,
            user.passwordHash
        );
        if (!passwordActualValida) {
            const nuevosIntentos = intentosPrevios + 1;

            if (nuevosIntentos >= MAX_INTENTOS_FALLIDOS_PASSWORD) {
                const bloqueadoHasta = new Date(
                    ahoraMs + DURACION_BLOQUEO_MS
                ).toISOString();
                await repo.update(id, {
                    intentosFallidosPassword: nuevosIntentos,
                    bloqueadoHasta,
                });

                throw new ErrorCuentaBloqueada(
                    'La contraseña actual es incorrecta. Superaste los 3 intentos fallidos y tu cuenta fue bloqueada por 30 minutos.',
                    bloqueadoHasta,
                    30
                );
            }

            await repo.update(id, {
                intentosFallidosPassword: nuevosIntentos,
                bloqueadoHasta: undefined,
            });

            const restantes = MAX_INTENTOS_FALLIDOS_PASSWORD - nuevosIntentos;
            throw new ErrorCredencialesInvalidas(
                `La contraseña actual es incorrecta. Te ${
                    restantes === 1 ? 'queda 1 intento' : `quedan ${restantes} intentos`
                } antes de que la cuenta se bloquee por 30 minutos.`,
                restantes
            );
        }

        if (nuevaPassword === passwordActual) {
            throw new ErrorValidacionUsuario(
                'La nueva contraseña debe ser diferente a la contraseña actual'
            );
        }

        const nuevoPasswordHash = await hashearPassword(nuevaPassword);
        await repo.update(id, {
            passwordHash: nuevoPasswordHash,
            intentosFallidosPassword: 0,
            bloqueadoHasta: undefined,
            debeCambiarPassword: false,
            ...(preguntaLimpia ? { preguntaSecreta: preguntaLimpia } : {}),
            ...(respuestaLimpia
                ? { respuestaSecretaHash: respuestaLimpia }
                : {}),
        });

        return {
            mensaje: requierePreguntaSecreta
                ? 'Contraseña y pregunta secreta actualizadas exitosamente'
                : 'Contraseña actualizada exitosamente',
        };
    }

    async solicitarRecuperacionPassword(
        email: string,
        ahoraMs: number = Date.now()
    ): Promise<{ mensaje: string }> {
        const emailLimpio = typeof email === 'string' ? email.trim() : '';
        if (!emailLimpio) {
            return { mensaje: MENSAJE_RECUPERACION_GENERICO };
        }

        const user = await this.obtenerRepo().findByEmail(emailLimpio);
        if (!user) {
            return { mensaje: MENSAJE_RECUPERACION_GENERICO };
        }

        const tokenRepo = this.obtenerTokenSeguridadRepo();
        const ultimoToken = await tokenRepo.findUltimoPorUsuarioYTipo(
            user.id,
            'RESET_PASSWORD'
        );
        if (
            ultimoToken &&
            ahoraMs - ultimoToken.createdAt.getTime() <
                ESPERA_MINIMA_RECUPERACION_PASSWORD_MS
        ) {
            return { mensaje: MENSAJE_RECUPERACION_GENERICO };
        }

        const ahora = new Date(ahoraMs);
        await tokenRepo.invalidarActivosPorUsuarioYTipo(
            user.id,
            'RESET_PASSWORD',
            ahora
        );

        const tokenPlano = randomBytes(32).toString('hex');
        const codigoHash = createHash('sha256')
            .update(tokenPlano)
            .digest('hex');
        const expiraEn = new Date(ahoraMs + DURACION_RESET_PASSWORD_MS);

        await tokenRepo.create({
            usuarioId: user.id,
            tipo: 'RESET_PASSWORD',
            codigoHash,
            expiraEn,
            createdAt: ahora,
        });

        const frontendBase = (
            process.env.FRONTEND_URL?.trim() || FRONTEND_URL_FALLBACK
        ).replace(/\/+$/, '');
        const linkReset = `${frontendBase}/restablecer-password?token=${encodeURIComponent(tokenPlano)}`;

        try {
            await this.emailService.enviarLinkRecuperacion({
                destinatario: user.email,
                nombre: user.nombre,
                linkReset,
                minutosValidez: 30,
            });
        } catch {
            // Siempre responde 200 con el mensaje genérico aunque falle el envío
        }

        return { mensaje: MENSAJE_RECUPERACION_GENERICO };
    }

    async restablecerPasswordPorToken(
        tokenPlano: string,
        nuevaPassword: string,
        ahoraMs: number = Date.now()
    ): Promise<{ mensaje: string }> {
        const tokenLimpio =
            typeof tokenPlano === 'string' ? tokenPlano.trim() : '';
        if (!tokenLimpio) {
            throw new ErrorValidacionUsuario(MENSAJE_TOKEN_RESET_INVALIDO);
        }

        if (typeof nuevaPassword !== 'string' || nuevaPassword.length < 6) {
            throw new ErrorValidacionUsuario(
                'La contraseña debe tener al menos 6 caracteres'
            );
        }

        const tokenRepo = this.obtenerTokenSeguridadRepo();
        const codigoHash = createHash('sha256')
            .update(tokenLimpio)
            .digest('hex');
        const registro = await tokenRepo.findByCodigoHashYTipo(
            codigoHash,
            'RESET_PASSWORD'
        );

        if (
            !registro ||
            registro.usadoEn !== null ||
            ahoraMs >= registro.expiraEn.getTime()
        ) {
            throw new ErrorValidacionUsuario(MENSAJE_TOKEN_RESET_INVALIDO);
        }

        const repo = this.obtenerRepo();
        const usuario = await repo.findById(registro.usuarioId);
        if (!usuario) {
            throw new ErrorValidacionUsuario(MENSAJE_TOKEN_RESET_INVALIDO);
        }

        const passwordHash = await hashearPassword(nuevaPassword);
        const tokenUsado = await tokenRepo.marcarUsado(
            registro.id,
            new Date(ahoraMs)
        );
        if (!tokenUsado) {
            throw new ErrorValidacionUsuario(MENSAJE_TOKEN_RESET_INVALIDO);
        }

        const actualizado = await repo.update(usuario.id, {
            passwordHash,
            intentosFallidosPassword: 0,
            bloqueadoHasta: undefined,
            debeCambiarPassword: false,
        });
        if (!actualizado) {
            throw new ErrorValidacionUsuario(MENSAJE_TOKEN_RESET_INVALIDO);
        }

        return { mensaje: 'Contraseña restablecida exitosamente' };
    }
}
