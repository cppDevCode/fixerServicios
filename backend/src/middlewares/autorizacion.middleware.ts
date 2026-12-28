import { Request, Response, NextFunction } from 'express';
import { esPersistenciaPostgresActiva, prisma } from '../config/database';
import { RespuestaApi } from '../interfaces/respuestaApi.interface';
import { RolUsuario } from '../interfaces/usuario.interface';
import { usuarioRepositorySingleton } from '../repository/usuario.repository';
import {
    ErrorAutenticacionJwt,
    extraerTokenBearer,
    IUsuarioAutenticadoJwt,
    jwtServiceSingleton,
    tieneEstructuraJwtCompacto,
} from '../service/jwt.service';

declare global {
    // eslint-disable-next-line @typescript-eslint/no-namespace
    namespace Express {
        interface Request {
            usuario?: IUsuarioAutenticadoJwt;
        }
    }
}

function obtenerCabecera(req: Request, nombre: string): string | undefined {
    const valor = req.headers[nombre];
    if (Array.isArray(valor)) {
        return valor[0]?.trim();
    }
    return typeof valor === 'string' && valor.trim() !== ''
        ? valor.trim()
        : undefined;
}

function esModoJwtEstricto(): boolean {
    return process.env.JWT_STRICT_MODE?.trim().toLowerCase() === 'true';
}

function responderNoAutenticado(res: Response, mensaje: string): void {
    res.status(401).json({
        codigo: 401,
        msj: mensaje,
        datos: null,
        code: 401,
        msg: mensaje,
        data: null,
    });
}

function responderAccesoDenegado(res: Response, mensaje: string): void {
    res.status(403).json({
        codigo: 403,
        msj: mensaje,
        datos: null,
        code: 403,
        msg: mensaje,
        data: null,
    });
}

/**
 * Middleware estricto de autenticación JWT (Bearer).
 * Exige siempre un token JWT válido, inyecta `req.usuario` o responde 401.
 */
export function autenticarJWT(
    req: Request,
    res: Response,
    next: NextFunction
): void {
    try {
        const token = extraerTokenBearer(req.headers.authorization);
        if (!token) {
            responderNoAutenticado(
                res,
                'No autenticado: se requiere token Bearer de sesión'
            );
            return;
        }

        req.usuario = jwtServiceSingleton.verificarToken(token);
        next();
    } catch (error: unknown) {
        const mensaje =
            error instanceof ErrorAutenticacionJwt
                ? error.message
                : 'Token de autenticación inválido';
        responderNoAutenticado(res, mensaje);
    }
}

/**
 * Middleware estricto de control de acceso basado en roles (RBAC).
 * Verifica la sesión JWT (si aún no fue validada) y comprueba que el rol
 * del usuario pertenezca al conjunto de roles autorizados.
 */
export function autorizarRoles(...rolesPermitidos: RolUsuario[]) {
    const conjuntoPermitidos = new Set<RolUsuario>(rolesPermitidos);

    return (req: Request, res: Response, next: NextFunction): void => {
        if (!req.usuario) {
            try {
                const token = extraerTokenBearer(req.headers.authorization);
                if (!token) {
                    responderNoAutenticado(
                        res,
                        'No autenticado: se requiere token Bearer de sesión'
                    );
                    return;
                }
                req.usuario = jwtServiceSingleton.verificarToken(token);
            } catch (error: unknown) {
                const mensaje =
                    error instanceof ErrorAutenticacionJwt
                        ? error.message
                        : 'Token de autenticación inválido';
                responderNoAutenticado(res, mensaje);
                return;
            }
        }

        if (!conjuntoPermitidos.has(req.usuario.rol)) {
            responderAccesoDenegado(
                res,
                `Acceso denegado: se requiere uno de los roles [${rolesPermitidos.join(', ')}]`
            );
            return;
        }

        next();
    };
}

/**
 * Middleware estricto de autorización por propiedad o rol ADMIN (basado solo en JWT).
 * Permite el acceso si el usuario autenticado es ADMIN o si su id coincide con `:id`.
 */
export function autorizarAdminOPropioUsuario(
    req: Request,
    res: Response,
    next: NextFunction
): void {
    if (!req.usuario) {
        responderNoAutenticado(
            res,
            'No autenticado: se requiere token Bearer de sesión'
        );
        return;
    }

    if (req.usuario.rol === 'ADMIN') {
        next();
        return;
    }

    const idObjetivo = Number(req.params.id);
    if (!Number.isInteger(idObjetivo) || idObjetivo <= 0) {
        res.status(400).json({
            code: 400,
            msg: 'ID de usuario inválido',
            data: null,
        });
        return;
    }

    if (req.usuario.id !== idObjetivo) {
        responderAccesoDenegado(
            res,
            'Acceso denegado: solo podés consultar o editar tu propio perfil'
        );
        return;
    }

    next();
}

/**
 * Middleware estricto de autorización exclusiva para el propio usuario (basado solo en JWT).
 * Rechaza con 403 a cualquier usuario (incluido ADMIN) cuyo id no coincida con `:id`.
 */
export function autorizarSoloPropioUsuario(
    req: Request,
    res: Response,
    next: NextFunction
): void {
    if (!req.usuario) {
        responderNoAutenticado(
            res,
            'No autenticado: se requiere token Bearer de sesión'
        );
        return;
    }

    const idObjetivo = Number(req.params.id);
    if (!Number.isInteger(idObjetivo) || idObjetivo <= 0) {
        res.status(400).json({
            code: 400,
            msg: 'ID de usuario inválido',
            data: null,
        });
        return;
    }

    if (req.usuario.id !== idObjetivo) {
        responderAccesoDenegado(
            res,
            'Acceso denegado: solo podés cambiar tu propia contraseña'
        );
        return;
    }

    next();
}

interface IIdentidadResuelta {
    usuario?: IUsuarioAutenticadoJwt;
}

/**
 * Resuelve la identidad autenticada priorizando criptográficamente el JWT Bearer.
 * En modo estricto (`JWT_STRICT_MODE=true`), rechaza peticiones sin Bearer válido.
 * En modo transicional (Etapas 1-2), permite cabeceras legacy `x-usuario-*` cuando
 * no se envía un JWT compacto real para preservar compatibilidad con suites existentes.
 */
function resolverIdentidadTransicional(req: Request): IIdentidadResuelta {
    if (req.usuario) {
        return { usuario: req.usuario };
    }

    const token = extraerTokenBearer(req.headers.authorization);
    const rolLegacyRaw = obtenerCabecera(req, 'x-usuario-rol')?.toUpperCase();

    if (token) {
        if (esModoJwtEstricto() || tieneEstructuraJwtCompacto(token) || !rolLegacyRaw) {
            const usuarioJwt = jwtServiceSingleton.verificarToken(token);
            req.usuario = usuarioJwt;
            return { usuario: usuarioJwt };
        }
    } else if (esModoJwtEstricto()) {
        throw new ErrorAutenticacionJwt(
            'No autenticado: se requiere token Bearer de sesión',
            'TOKEN_AUSENTE'
        );
    }

    if (!rolLegacyRaw) {
        return { usuario: undefined };
    }

    const usuarioIdRaw = Number(obtenerCabecera(req, 'x-usuario-id'));
    const prestadorIdRaw = Number(obtenerCabecera(req, 'x-prestador-id'));

    const usuarioLegacy: IUsuarioAutenticadoJwt = {
        id: Number.isInteger(usuarioIdRaw) && usuarioIdRaw > 0 ? usuarioIdRaw : 0,
        email: '',
        rol: rolLegacyRaw as RolUsuario,
        ...(Number.isInteger(prestadorIdRaw) && prestadorIdRaw > 0
            ? { prestadorId: prestadorIdRaw }
            : {}),
    };

    req.usuario = usuarioLegacy;
    return { usuario: usuarioLegacy };
}

export function verificarPermisoAdminCategorias(
    req: Request,
    res: Response,
    next: NextFunction
): void {
    let usuario: IUsuarioAutenticadoJwt | undefined;
    try {
        ({ usuario } = resolverIdentidadTransicional(req));
    } catch (error: unknown) {
        const mensaje =
            error instanceof ErrorAutenticacionJwt
                ? error.message
                : 'Token de autenticación inválido';
        responderNoAutenticado(res, mensaje);
        return;
    }

    if (!usuario || usuario.rol === 'ADMIN') {
        next();
        return;
    }

    const respuesta: RespuestaApi<null> = {
        codigo: 403,
        msj: 'Acceso denegado: solo un usuario con rol ADMIN puede administrar categorías',
        datos: null,
    };
    res.status(403).json(respuesta);
}

export function verificarPermisoCrearOEliminarPrestador(
    req: Request,
    res: Response,
    next: NextFunction
): void {
    let usuario: IUsuarioAutenticadoJwt | undefined;
    try {
        ({ usuario } = resolverIdentidadTransicional(req));
    } catch (error: unknown) {
        const mensaje =
            error instanceof ErrorAutenticacionJwt
                ? error.message
                : 'Token de autenticación inválido';
        responderNoAutenticado(res, mensaje);
        return;
    }

    if (!usuario) {
        next();
        return;
    }

    if (usuario.rol === 'ADMIN') {
        next();
        return;
    }

    const respuesta: RespuestaApi<null> = {
        codigo: 403,
        msj: 'Acceso denegado: solo un usuario con rol ADMIN puede crear o eliminar prestadores',
        datos: null,
    };
    res.status(403).json(respuesta);
}

export function verificarPermisoEditarPrestador(
    req: Request,
    res: Response,
    next: NextFunction
): void | Promise<void> {
    let usuario: IUsuarioAutenticadoJwt | undefined;
    try {
        ({ usuario } = resolverIdentidadTransicional(req));
    } catch (error: unknown) {
        const mensaje =
            error instanceof ErrorAutenticacionJwt
                ? error.message
                : 'Token de autenticación inválido';
        responderNoAutenticado(res, mensaje);
        return;
    }

    if (!usuario) {
        next();
        return;
    }

    if (usuario.rol === 'ADMIN') {
        next();
        return;
    }

    if (usuario.rol === 'PRESTADOR') {
        const prestadorIdSesion = Number(usuario.prestadorId);
        const usuarioIdSesion =
            Number.isInteger(usuario.id) && usuario.id > 0
                ? usuario.id
                : undefined;
        const prestadorIdObjetivo = Number(req.params.id || req.body?.id);

        if (
            Number.isInteger(prestadorIdSesion) &&
            prestadorIdSesion > 0 &&
            prestadorIdSesion === prestadorIdObjetivo
        ) {
            if (esPersistenciaPostgresActiva()) {
                return (async () => {
                    try {
                        const cuenta = await prisma.usuario.findFirst({
                            where: usuarioIdSesion
                                ? { id: usuarioIdSesion }
                                : { prestadorId: prestadorIdSesion },
                        });

                        if (
                            cuenta?.bloqueadoHasta &&
                            cuenta.bloqueadoHasta.getTime() > Date.now()
                        ) {
                            const minutosRestantes = Math.max(
                                1,
                                Math.ceil(
                                    (cuenta.bloqueadoHasta.getTime() -
                                        Date.now()) /
                                        60000
                                )
                            );
                            res.status(423).json({
                                codigo: 423,
                                msj: `Tu cuenta está bloqueada por intentos fallidos de contraseña. No podés editar tu ficha profesional durante los próximos ${minutosRestantes} ${
                                    minutosRestantes === 1
                                        ? 'minuto'
                                        : 'minutos'
                                }.`,
                                datos: null,
                            });
                            return;
                        }

                        const requiereCambio = cuenta
                            ? Boolean(cuenta.debeCambiarPassword)
                            : Boolean(usuario.debeCambiarPassword);

                        if (requiereCambio) {
                            res.status(403).json({
                                codigo: 403,
                                msj: 'Debés cambiar tu contraseña temporal antes de editar tu ficha profesional',
                                datos: null,
                            });
                            return;
                        }

                        if (
                            req.body &&
                            typeof req.body === 'object' &&
                            'ratingPromedio' in req.body
                        ) {
                            delete (req.body as Record<string, unknown>)
                                .ratingPromedio;
                        }
                        next();
                    } catch (err) {
                        next(err);
                    }
                })();
            }

            const bloqueo = usuarioRepositorySingleton.obtenerBloqueoActivo(
                usuarioIdSesion,
                prestadorIdSesion
            );
            if (bloqueo) {
                const respuestaBloqueada: RespuestaApi<null> = {
                    codigo: 423,
                    msj: `Tu cuenta está bloqueada por intentos fallidos de contraseña. No podés editar tu ficha profesional durante los próximos ${bloqueo.minutosRestantes} ${
                        bloqueo.minutosRestantes === 1 ? 'minuto' : 'minutos'
                    }.`,
                    datos: null,
                };
                res.status(423).json(respuestaBloqueada);
                return;
            }

            const existeEnRepositorio =
                usuarioIdSesion !== undefined &&
                usuarioRepositorySingleton.existsById(usuarioIdSesion);
            const debeCambiarClave = existeEnRepositorio
                ? usuarioRepositorySingleton.requiereCambioPassword(
                      usuarioIdSesion,
                      prestadorIdSesion
                  )
                : Boolean(
                      usuario.debeCambiarPassword ||
                          usuarioRepositorySingleton.requiereCambioPassword(
                              usuarioIdSesion,
                              prestadorIdSesion
                          )
                  );

            if (debeCambiarClave) {
                const respuestaCambioObligatorio: RespuestaApi<null> = {
                    codigo: 403,
                    msj: 'Debés cambiar tu contraseña temporal antes de editar tu ficha profesional',
                    datos: null,
                };
                res.status(403).json(respuestaCambioObligatorio);
                return;
            }

            if (
                req.body &&
                typeof req.body === 'object' &&
                'ratingPromedio' in req.body
            ) {
                delete (req.body as Record<string, unknown>).ratingPromedio;
            }
            next();
            return;
        }

        const respuestaPropio: RespuestaApi<null> = {
            codigo: 403,
            msj: 'Acceso denegado: el rol PRESTADOR solo puede editar sus propios datos profesionales',
            datos: null,
        };
        res.status(403).json(respuestaPropio);
        return;
    }

    const respuestaDenegada: RespuestaApi<null> = {
        codigo: 403,
        msj: 'Acceso denegado: el perfil de usuario no tiene permisos para modificar datos de prestadores',
        datos: null,
    };
    res.status(403).json(respuestaDenegada);
}

export function verificarPermisoAdminUsuarios(
    req: Request,
    res: Response,
    next: NextFunction
): void {
    let usuario: IUsuarioAutenticadoJwt | undefined;
    try {
        ({ usuario } = resolverIdentidadTransicional(req));
    } catch (error: unknown) {
        const mensaje =
            error instanceof ErrorAutenticacionJwt
                ? error.message
                : 'Token de autenticación inválido';
        responderNoAutenticado(res, mensaje);
        return;
    }

    if (!usuario || usuario.rol === 'ADMIN') {
        next();
        return;
    }

    res.status(403).json({
        code: 403,
        msg: 'Acceso denegado: solo el rol ADMIN puede administrar el padrón de usuarios',
        data: null,
    });
}
