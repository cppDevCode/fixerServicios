import { Request, Response, NextFunction } from 'express';
import { esPersistenciaPostgresActiva } from '../config/database';
import { IPrestador } from '../interfaces/prestador.interface';
import { PropositoOtp } from '../service/otp.service';
import {
    ErrorValidacionPrestador,
    PrestadorService,
} from '../service/prestador.service';
import {
    ErrorCredencialesInvalidas,
    ErrorCuentaBloqueada,
    ErrorDemasiadosIntentosOtp,
    ErrorEnvioCorreoOtp,
    ErrorValidacionUsuario,
    UsuarioService,
} from '../service/usuario.service';

const parsearIdEnteroPositivo = (valor: unknown): number | null => {
    const num = Number(valor);
    return Number.isInteger(num) && num > 0 ? num : null;
};

const esPropositoOtpValido = (valor: unknown): valor is PropositoOtp => {
    return valor === 'REGISTRO' || valor === 'LOGIN';
};

export class UsuarioController {
    private readonly service: UsuarioService;
    private readonly prestadorService: PrestadorService;

    constructor(
        service = new UsuarioService(),
        prestadorService = new PrestadorService()
    ) {
        this.service = service;
        this.prestadorService = prestadorService;
    }

    // Métodos usuarios

    getAll = async (req: Request, res: Response, next: NextFunction) => {
        try {
            const page = Number(req.query.page) || 1;
            const limit = Number(req.query.limit) || 10;
            const search =
                typeof req.query.search === 'string' ? req.query.search : '';

            if (
                req.query.rol !== undefined &&
                typeof req.query.rol !== 'string'
            ) {
                return res.status(400).json({
                    code: 400,
                    msg: 'Rol inválido. Valores permitidos: ADMIN, PRESTADOR, USUARIO',
                    data: null,
                });
            }

            if (
                req.query.estado !== undefined &&
                typeof req.query.estado !== 'string'
            ) {
                return res.status(400).json({
                    code: 400,
                    msg: 'Estado inválido. Valores permitidos: BLOQUEADO, VERIFICADO, SIN_VERIFICAR',
                    data: null,
                });
            }

            const result = await this.service.listarUsuarios(
                page,
                limit,
                search,
                {
                    rol: req.query.rol,
                    estado: req.query.estado,
                }
            );

            res.status(200).json({
                code: 200,
                msg: 'Ok',
                data: result.items,
                meta: result.meta,
            });
        } catch (error: unknown) {
            if (error instanceof ErrorValidacionUsuario) {
                return res
                    .status(400)
                    .json({ code: 400, msg: error.message, data: null });
            }
            next(error);
        }
    };

    getById = async (req: Request, res: Response, next: NextFunction) => {
        try {
            const id = parsearIdEnteroPositivo(req.params.id);
            if (id === null) {
                return res
                    .status(400)
                    .json({ code: 400, msg: 'ID de usuario inválido', data: null });
            }

            const user = await this.service.obtenerUsuarioPorId(id);
            res.status(200).json({ code: 200, msg: 'Ok', data: user });
        } catch (error: unknown) {
            if (error instanceof Error && error.message === 'Usuario no encontrado') {
                return res
                    .status(404)
                    .json({ code: 404, msg: error.message, data: null });
            }
            next(error);
        }
    };

    update = async (req: Request, res: Response, next: NextFunction) => {
        try {
            const id = parsearIdEnteroPositivo(req.params.id);
            if (id === null) {
                return res
                    .status(400)
                    .json({ code: 400, msg: 'ID de usuario inválido', data: null });
            }

            const user = await this.service.actualizarUsuario(id, req.body);
            res
                .status(200)
                .json({ code: 200, msg: 'Usuario actualizado', data: user });
        } catch (error: unknown) {
            if (error instanceof Error && error.message === 'Usuario no encontrado') {
                return res
                    .status(404)
                    .json({ code: 404, msg: error.message, data: null });
            }
            if (
                error instanceof Error &&
                error.message === 'El email ya está en uso por otro usuario'
            ) {
                return res
                    .status(400)
                    .json({ code: 400, msg: error.message, data: null });
            }
            next(error);
        }
    };

    create = async (req: Request, res: Response, next: NextFunction) => {
        try {
            const {
                nombre,
                apellido,
                email,
                password,
                preguntaSecreta,
                respuestaSecreta,
                esPrestador,
                especialidad,
                ubicacionId,
            } = req.body ?? {};

            if (!nombre || !apellido || !email || !password) {
                return res
                    .status(400)
                    .json({ code: 400, msg: 'Faltan datos obligatorios', data: null });
            }

            const rol = esPrestador ? 'PRESTADOR' : 'USUARIO';
            const ubicacionIdLimpia =
                parsearIdEnteroPositivo(ubicacionId) ?? undefined;

            if (!esPrestador) {
                const {
                    usuario: nuevoUsuario,
                    requiereOtp,
                    proposito,
                    correoEnviado,
                } = await this.service.registrarUsuarioConOtp({
                    nombre,
                    apellido,
                    email,
                    passwordHash: password,
                    rol,
                    preguntaSecreta,
                    respuestaSecretaHash: respuestaSecreta,
                    ubicacionId: ubicacionIdLimpia,
                });

                return res.status(201).json({
                    code: 201,
                    msg: 'Usuario registrado exitosamente',
                    data: {
                        usuario: nuevoUsuario,
                        prestador: null,
                        requiereOtp,
                        proposito,
                        correoEnviado,
                    },
                });
            }

            const datosPrestador = {
                nombre,
                apellido,
                matricula: `MAT-${Date.now()}`,
                aniosExperiencia: 0,
                acercaDe: 'Profesional registrado en Fixer',
                ofreceGarantia: false,
                categoriaId: especialidad || 1,
                ubicacionId: ubicacionIdLimpia,
                telefono: { codPais: '+54', codArea: '11', nroTelefono: '' },
            };

            const datosUsuarioRegistro = {
                nombre,
                apellido,
                email,
                passwordHash: password,
                rol: 'PRESTADOR' as const,
                preguntaSecreta,
                respuestaSecretaHash: respuestaSecreta,
                ubicacionId: ubicacionIdLimpia,
            };

            if (esPersistenciaPostgresActiva()) {
                const {
                    usuario: nuevoUsuario,
                    prestador: prestadorCreado,
                    requiereOtp,
                    proposito,
                    correoEnviado,
                } = await this.service.registrarPrestadorConOtp(
                    datosPrestador,
                    datosUsuarioRegistro,
                    this.prestadorService
                );

                return res.status(201).json({
                    code: 201,
                    msg: 'Usuario registrado exitosamente',
                    data: {
                        usuario: nuevoUsuario,
                        prestador: prestadorCreado,
                        requiereOtp,
                        proposito,
                        correoEnviado,
                    },
                });
            }

            // En memoria: validar usuario antes y revertir el prestador si falla el alta del usuario
            await this.service.validarPrecondicionesRegistro(datosUsuarioRegistro);
            const prestadorCreado: IPrestador =
                this.prestadorService.crear(datosPrestador);

            try {
                const {
                    usuario: nuevoUsuario,
                    requiereOtp,
                    proposito,
                    correoEnviado,
                } = await this.service.registrarUsuarioConOtp({
                    ...datosUsuarioRegistro,
                    prestadorId: prestadorCreado.id,
                });

                res.status(201).json({
                    code: 201,
                    msg: 'Usuario registrado exitosamente',
                    data: {
                        usuario: nuevoUsuario,
                        prestador: prestadorCreado,
                        requiereOtp,
                        proposito,
                        correoEnviado,
                    },
                });
            } catch (errorRegistro: unknown) {
                this.prestadorService.eliminar(prestadorCreado.id);
                throw errorRegistro;
            }
        } catch (error: unknown) {
            if (error instanceof ErrorValidacionPrestador) {
                return res
                    .status(400)
                    .json({ code: 400, msg: error.message, data: null });
            }
            if (
                error instanceof Error &&
                (error.message === 'El email ya está registrado' ||
                    error.message === 'Formato de email inválido' ||
                    error.message ===
                        'La contraseña debe tener al menos 6 caracteres' ||
                    error.message === 'La respuesta secreta es obligatoria' ||
                    error.message.startsWith('La ubicación con id '))
            ) {
                return res
                    .status(400)
                    .json({ code: 400, msg: error.message, data: null });
            }
            next(error);
        }
    };

    // Métodos de autenticación y recuperación de contraseña

    login = async (req: Request, res: Response, next: NextFunction) => {
        try {
            const { email, password } = req.body ?? {};

            if (!email || !password) {
                return res.status(400).json({
                    code: 400,
                    msg: 'Email y contraseña son requeridos',
                    data: null,
                });
            }

            const result = await this.service.login(email, password);

            res.status(200).json({
                code: 200,
                msg: 'Código de verificación enviado a tu correo',
                data: result,
            });
        } catch (error: unknown) {
            if (error instanceof ErrorCuentaBloqueada) {
                return res.status(423).json({
                    code: 423,
                    msg: error.message,
                    data: {
                        bloqueadoHasta: error.bloqueadoHasta,
                        minutosRestantes: error.minutosRestantes,
                    },
                });
            }
            if (error instanceof ErrorEnvioCorreoOtp) {
                return res
                    .status(503)
                    .json({ code: 503, msg: error.message, data: null });
            }
            if (error instanceof Error && error.message === 'Credenciales inválidas') {
                return res
                    .status(401)
                    .json({ code: 401, msg: error.message, data: null });
            }
            next(error);
        }
    };

    verificarOtp = async (req: Request, res: Response, next: NextFunction) => {
        try {
            const { email, codigo, proposito } = req.body ?? {};

            if (
                typeof email !== 'string' ||
                email.trim() === '' ||
                typeof codigo !== 'string' ||
                codigo.trim() === '' ||
                !esPropositoOtpValido(proposito)
            ) {
                return res.status(400).json({
                    code: 400,
                    msg: 'Email, código y propósito válido (REGISTRO o LOGIN) son requeridos',
                    data: null,
                });
            }

            const result = await this.service.verificarOtp(
                email,
                codigo,
                proposito
            );

            res.status(200).json({
                code: 200,
                msg: 'Login exitoso',
                data: result,
            });
        } catch (error: unknown) {
            if (error instanceof ErrorCuentaBloqueada) {
                return res.status(423).json({
                    code: 423,
                    msg: error.message,
                    data: {
                        bloqueadoHasta: error.bloqueadoHasta,
                        minutosRestantes: error.minutosRestantes,
                    },
                });
            }
            if (error instanceof ErrorCredencialesInvalidas) {
                return res.status(401).json({
                    code: 401,
                    msg: error.message,
                    data:
                        error.intentosRestantes !== undefined
                            ? { intentosRestantes: error.intentosRestantes }
                            : null,
                });
            }
            if (error instanceof ErrorValidacionUsuario) {
                return res
                    .status(400)
                    .json({ code: 400, msg: error.message, data: null });
            }
            next(error);
        }
    };

    reenviarOtp = async (req: Request, res: Response, next: NextFunction) => {
        try {
            const { email, proposito } = req.body ?? {};

            if (
                typeof email !== 'string' ||
                email.trim() === '' ||
                !esPropositoOtpValido(proposito)
            ) {
                return res.status(400).json({
                    code: 400,
                    msg: 'Email y propósito válido (REGISTRO o LOGIN) son requeridos',
                    data: null,
                });
            }

            const result = await this.service.reenviarOtp(email, proposito);

            res.status(200).json({
                code: 200,
                msg: result.mensaje,
                data: result,
            });
        } catch (error: unknown) {
            if (error instanceof ErrorCuentaBloqueada) {
                return res.status(423).json({
                    code: 423,
                    msg: error.message,
                    data: {
                        bloqueadoHasta: error.bloqueadoHasta,
                        minutosRestantes: error.minutosRestantes,
                    },
                });
            }
            if (error instanceof ErrorDemasiadosIntentosOtp) {
                return res.status(429).json({
                    code: 429,
                    msg: error.message,
                    data: { segundosRestantes: error.segundosRestantes },
                });
            }
            if (error instanceof ErrorEnvioCorreoOtp) {
                return res
                    .status(503)
                    .json({ code: 503, msg: error.message, data: null });
            }
            next(error);
        }
    };

    cambiarPasswordAutenticado = async (
        req: Request,
        res: Response,
        next: NextFunction
    ) => {
        try {
            const id = parsearIdEnteroPositivo(req.params.id);
            if (id === null) {
                return res
                    .status(400)
                    .json({ code: 400, msg: 'ID de usuario inválido', data: null });
            }

            if (!req.usuario || req.usuario.id !== id) {
                return res.status(403).json({
                    code: 403,
                    msg: 'Acceso denegado: solo podés cambiar tu propia contraseña',
                    data: null,
                });
            }

            const {
                passwordActual,
                nuevaPassword,
                confirmarPassword,
                preguntaSecreta,
                respuestaSecreta,
            } = req.body ?? {};

            const resultado = await this.service.cambiarPasswordAutenticado(id, {
                passwordActual:
                    typeof passwordActual === 'string' ? passwordActual : '',
                nuevaPassword:
                    typeof nuevaPassword === 'string' ? nuevaPassword : '',
                confirmarPassword:
                    typeof confirmarPassword === 'string'
                        ? confirmarPassword
                        : '',
                preguntaSecreta:
                    typeof preguntaSecreta === 'string'
                        ? preguntaSecreta
                        : undefined,
                respuestaSecreta:
                    typeof respuestaSecreta === 'string'
                        ? respuestaSecreta
                        : undefined,
            });

            res.status(200).json({
                code: 200,
                msg: resultado.mensaje,
                data: resultado,
            });
        } catch (error: unknown) {
            if (error instanceof ErrorValidacionUsuario) {
                return res
                    .status(400)
                    .json({ code: 400, msg: error.message, data: null });
            }
            if (error instanceof ErrorCredencialesInvalidas) {
                return res.status(401).json({
                    code: 401,
                    msg: error.message,
                    data: { intentosRestantes: error.intentosRestantes },
                });
            }
            if (error instanceof ErrorCuentaBloqueada) {
                return res.status(423).json({
                    code: 423,
                    msg: error.message,
                    data: {
                        bloqueadoHasta: error.bloqueadoHasta,
                        minutosRestantes: error.minutosRestantes,
                    },
                });
            }
            if (error instanceof Error && error.message === 'Usuario no encontrado') {
                return res
                    .status(404)
                    .json({ code: 404, msg: error.message, data: null });
            }
            next(error);
        }
    };

    recuperarPassword = async (
        req: Request,
        res: Response,
        next: NextFunction
    ) => {
        try {
            const { email } = req.body ?? {};
            const result = await this.service.solicitarRecuperacionPassword(
                typeof email === 'string' ? email : ''
            );
            res.status(200).json({
                code: 200,
                msg: result.mensaje,
                data: result,
            });
        } catch (error: unknown) {
            next(error);
        }
    };

    restablecerPassword = async (
        req: Request,
        res: Response,
        next: NextFunction
    ) => {
        try {
            const { token, nuevaPassword } = req.body ?? {};
            const result = await this.service.restablecerPasswordPorToken(
                typeof token === 'string' ? token : '',
                typeof nuevaPassword === 'string' ? nuevaPassword : ''
            );
            res.status(200).json({
                code: 200,
                msg: result.mensaje,
                data: null,
            });
        } catch (error: unknown) {
            if (error instanceof ErrorValidacionUsuario) {
                return res
                    .status(400)
                    .json({ code: 400, msg: error.message, data: null });
            }
            next(error);
        }
    };
}
