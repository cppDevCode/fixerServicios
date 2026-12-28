import { createHash, randomBytes } from 'node:crypto';
import { ITokenSeguridadRepository } from '../interfaces/tokenSeguridad.interface';
import {
    IActualizarUsuarioPayload,
    IUsuario,
    IUsuarioPublico,
} from '../interfaces/usuario.interface';
import { tokenSeguridadRepositorySingleton } from '../repository/tokenSeguridad.repository';
import {
    UbicacionRepository,
    ubicacionRepositorySingleton,
} from '../repository/ubicacion.repository';
import {
    UsuarioRepository,
    usuarioRepositorySingleton,
} from '../repository/usuario.repository';
import { PrestadorService } from './prestador.service';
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
    constructor(
        private readonly repo: UsuarioRepository = usuarioRepositorySingleton,
        private readonly ubicacionRepo: UbicacionRepository = ubicacionRepositorySingleton,
        private readonly otpService: OtpService = otpServiceSingleton,
        private readonly emailService: EmailService = emailServiceSingleton,
        private readonly tokenSeguridadRepo: ITokenSeguridadRepository = tokenSeguridadRepositorySingleton
    ) {}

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

    private proyectarPublico(usuario: IUsuario): IUsuarioPublico {
        const {
            passwordHash: _passwordHash,
            respuestaSecretaHash: _respuestaSecretaHash,
            intentosFallidosPassword: _intentosFallidosPassword,
            ...datosPublicos
        } = usuario;
        void _passwordHash;
        void _respuestaSecretaHash;
        void _intentosFallidosPassword;

        const ubicacion =
            usuario.ubicacionId !== undefined
                ? this.ubicacionRepo.findById(usuario.ubicacionId)
                : undefined;

        const bloqueoVigente =
            datosPublicos.bloqueadoHasta &&
            new Date(datosPublicos.bloqueadoHasta).getTime() > Date.now()
                ? datosPublicos.bloqueadoHasta
                : undefined;

        return {
            ...datosPublicos,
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
        search: string = ''
    ) {
        let usuarios = await this.repo.findAll();

        if (search) {
            const searchNormalizado = normalizarTexto(search);
            const ubicaciones = await this.repo.findAllUbicaciones();

            usuarios = usuarios.filter((u) => {
                const ubicacion = ubicaciones.find((ub) => ub.id === u.ubicacionId);
                const localidad = ubicacion ? ubicacion.localidad : '';
                const provincia = ubicacion ? ubicacion.provincia : '';

                const email = normalizarTexto(u.email);
                const nombre = normalizarTexto(u.nombre);
                const apellido = normalizarTexto(u.apellido);
                const localidadNormalizada = normalizarTexto(localidad);
                const provinciaNormalizada = normalizarTexto(provincia);

                return (
                    email.includes(searchNormalizado) ||
                    nombre.includes(searchNormalizado) ||
                    apellido.includes(searchNormalizado) ||
                    localidadNormalizada.includes(searchNormalizado) ||
                    provinciaNormalizada.includes(searchNormalizado)
                );
            });
        }

        const total = usuarios.length;
        const startIndex = (page - 1) * limit;
        const items = usuarios
            .slice(startIndex, startIndex + limit)
            .map((u) => this.proyectarPublico(u));

        return {
            items,
            meta: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit) || 1,
            },
        };
    }

    async obtenerUsuarioPorId(id: number): Promise<IUsuarioPublico> {
        const usuario = await this.repo.findById(id);
        if (!usuario) throw new Error('Usuario no encontrado');
        return this.proyectarPublico(usuario);
    }

    async actualizarUsuario(
        id: number,
        data: IActualizarUsuarioPayload
    ): Promise<IUsuarioPublico> {
        const actual = await this.repo.findById(id);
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
            const existing = await this.repo.findByEmail(email);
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
                const existente = this.ubicacionRepo.findById(ubicacionIdActualizada);
                if (existente) {
                    const nuevaUbicacion = this.ubicacionRepo.findOrCreate({
                        pais: existente.pais,
                        provincia: provincia ?? existente.provincia,
                        localidad: localidad ?? existente.localidad,
                        codigoPostal: codigoPostal ?? existente.codigoPostal,
                        radio: radioNumerico ?? existente.radio,
                    });
                    ubicacionIdActualizada = nuevaUbicacion.id;
                }
            } else {
                const nuevaUbicacion = this.ubicacionRepo.findOrCreate({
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

        const updated = await this.repo.update(id, datosActualizacion);
        if (!updated) throw new Error('Usuario no encontrado');

        return this.proyectarPublico(updated);
    }

    async crearUsuario(
        data: Omit<IUsuario, 'id' | 'createdAt'>
    ): Promise<IUsuarioPublico> {
        this.validarDatosRegistro(data);

        const existing = await this.repo.findByEmail(data.email);
        if (existing) {
            throw new Error('El email ya está registrado');
        }

        if (data.ubicacionId !== undefined) {
            const ubicacionExiste = this.ubicacionRepo.findById(data.ubicacionId);
            if (!ubicacionExiste) {
                throw new Error(`La ubicación con id ${data.ubicacionId} no existe`);
            }
        }

        const passwordHash = await hashearPassword(data.passwordHash);
        const creado = await this.repo.create({
            ...data,
            passwordHash,
            emailVerificado: false,
        });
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

    private emitirSesionUsuario(user: IUsuario) {
        let prestadorId: number | null = user.prestadorId ?? null;

        if (user.rol === 'PRESTADOR' && !prestadorId) {
            try {
                const prestadorService = new PrestadorService();
                const prestadores = prestadorService.listar({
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
        const user = await this.repo.findByEmail(email);

        if (!user) {
            throw new Error('Credenciales inválidas');
        }

        const bloqueoExpirado = this.verificarBloqueoActivo(user, ahoraMs);
        if (bloqueoExpirado) {
            await this.repo.update(user.id, {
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
        const user = await this.repo.findByEmail(email);

        if (!user) {
            throw new ErrorCredencialesInvalidas(MENSAJE_OTP_GENERICO);
        }

        const bloqueoExpirado = this.verificarBloqueoActivo(user, ahoraMs);
        if (bloqueoExpirado) {
            await this.repo.update(user.id, {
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

        await this.repo.update(user.id, { emailVerificado: true });

        return this.emitirSesionUsuario(user);
    }

    async reenviarOtp(
        email: string,
        proposito: PropositoOtp,
        ahoraMs: number = Date.now()
    ): Promise<{ mensaje: string }> {
        const user = await this.repo.findByEmail(email);

        if (!user) {
            return { mensaje: MENSAJE_REENVIO_GENERICO };
        }

        const bloqueoExpirado = this.verificarBloqueoActivo(user, ahoraMs);
        if (bloqueoExpirado) {
            await this.repo.update(user.id, {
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

        const user = await this.repo.findById(id);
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
                await this.repo.update(id, {
                    intentosFallidosPassword: nuevosIntentos,
                    bloqueadoHasta,
                });

                throw new ErrorCuentaBloqueada(
                    'La contraseña actual es incorrecta. Superaste los 3 intentos fallidos y tu cuenta fue bloqueada por 30 minutos.',
                    bloqueadoHasta,
                    30
                );
            }

            await this.repo.update(id, {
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
        await this.repo.update(id, {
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

    async establecerPassword(id: number, nuevaPlana: string): Promise<void> {
        if (!nuevaPlana || nuevaPlana.length < 6) {
            throw new ErrorValidacionUsuario(
                'La contraseña debe tener al menos 6 caracteres'
            );
        }

        const actual = await this.repo.findById(id);
        if (!actual) {
            throw new Error('Usuario no encontrado');
        }

        const passwordHash = await hashearPassword(nuevaPlana);
        const actualizado = await this.repo.update(id, { passwordHash });
        if (!actualizado) {
            throw new Error('Usuario no encontrado');
        }
    }

    async obtenerPreguntaSecreta(email: string) {
        const user = await this.repo.findByEmail(email);
        if (!user) throw new Error('Usuario no encontrado');
        return { id: user.id, preguntaSecreta: user.preguntaSecreta };
    }

    async solicitarRecuperacionPassword(
        email: string,
        ahoraMs: number = Date.now()
    ): Promise<{ mensaje: string }> {
        const emailLimpio = typeof email === 'string' ? email.trim() : '';
        if (!emailLimpio) {
            return { mensaje: MENSAJE_RECUPERACION_GENERICO };
        }

        const user = await this.repo.findByEmail(emailLimpio);
        if (!user) {
            return { mensaje: MENSAJE_RECUPERACION_GENERICO };
        }

        const ultimoToken =
            await this.tokenSeguridadRepo.findUltimoPorUsuarioYTipo(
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
        await this.tokenSeguridadRepo.invalidarActivosPorUsuarioYTipo(
            user.id,
            'RESET_PASSWORD',
            ahora
        );

        const tokenPlano = randomBytes(32).toString('hex');
        const codigoHash = createHash('sha256')
            .update(tokenPlano)
            .digest('hex');
        const expiraEn = new Date(ahoraMs + DURACION_RESET_PASSWORD_MS);

        await this.tokenSeguridadRepo.create({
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

        const codigoHash = createHash('sha256')
            .update(tokenLimpio)
            .digest('hex');
        const registro = await this.tokenSeguridadRepo.findByCodigoHashYTipo(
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

        const usuario = await this.repo.findById(registro.usuarioId);
        if (!usuario) {
            throw new ErrorValidacionUsuario(MENSAJE_TOKEN_RESET_INVALIDO);
        }

        const passwordHash = await hashearPassword(nuevaPassword);
        const actualizado = await this.repo.update(usuario.id, {
            passwordHash,
            intentosFallidosPassword: 0,
            bloqueadoHasta: undefined,
            debeCambiarPassword: false,
        });
        if (!actualizado) {
            throw new ErrorValidacionUsuario(MENSAJE_TOKEN_RESET_INVALIDO);
        }

        await this.tokenSeguridadRepo.marcarUsado(
            registro.id,
            new Date(ahoraMs)
        );

        return { mensaje: 'Contraseña restablecida exitosamente' };
    }

    async recuperarPassword(email: string, respuestaPlana: string) {
        const user = await this.repo.findByEmail(email);
        if (!user) throw new Error('Usuario no encontrado');

        if (user.respuestaSecretaHash !== respuestaPlana) {
            throw new Error('Respuesta secreta incorrecta');
        }

        return { mensaje: 'Contraseña restablecida exitosamente' };
    }
}
