export type RolUsuario = 'ADMIN' | 'PRESTADOR' | 'USUARIO';

export interface IUsuarioSesion {
    id: number;
    nombre: string;
    apellido?: string;
    email: string;
    rol: RolUsuario;
    prestadorId?: number;
    debeCambiarPassword?: boolean;
}

export const EVENTO_CAMBIO_SESION = 'fixer-sesion-cambiada';

export interface ISesionValida {
    token: string;
    usuario: IUsuarioSesion;
}

export type ResultadoAccesoRuta =
    | {
          permitido: true;
          sesion: ISesionValida;
      }
    | {
          permitido: false;
          redirigirA: '/login' | '/';
          limpiarSesion: boolean;
      };

export function obtenerTokenActual(): string | null {
    if (typeof window === 'undefined' || !window.localStorage) {
        return null;
    }

    const token = window.localStorage.getItem('token');
    return token && token.trim() !== '' ? token.trim() : null;
}

export function tieneSesionEnStorage(): boolean {
    if (typeof window === 'undefined' || !window.localStorage) {
        return false;
    }

    return Boolean(
        window.localStorage.getItem('token') ||
            window.localStorage.getItem('usuario')
    );
}

export function decodificarPayloadJwt(
    token: string
): Record<string, unknown> | null {
    const partes = token.split('.');
    if (partes.length !== 3 || partes.some((parte) => parte.length === 0)) {
        return null;
    }

    try {
        const base64 = partes[1].replace(/-/g, '+').replace(/_/g, '/');
        const padding = '='.repeat((4 - (base64.length % 4)) % 4);
        const jsonTexto = atob(`${base64}${padding}`);
        const payload = JSON.parse(jsonTexto) as unknown;
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
            return null;
        }
        return payload as Record<string, unknown>;
    } catch {
        return null;
    }
}

export function esTokenJwtVigente(
    token: string | null | undefined,
    ahoraMs: number = Date.now()
): boolean {
    if (!token || typeof token !== 'string') {
        return false;
    }

    const payload = decodificarPayloadJwt(token.trim());
    if (!payload) {
        return false;
    }

    const exp = payload.exp;
    if (typeof exp !== 'number' || !Number.isFinite(exp)) {
        return false;
    }

    return exp * 1000 > ahoraMs;
}

export function obtenerSesionValida(
    ahoraMs: number = Date.now()
): ISesionValida | null {
    const token = obtenerTokenActual();
    const usuario = obtenerUsuarioActual();

    if (!token || !usuario || !esTokenJwtVigente(token, ahoraMs)) {
        return null;
    }

    return { token, usuario };
}

export function evaluarAccesoRuta(
    rolesPermitidos?: RolUsuario[],
    ahoraMs: number = Date.now()
): ResultadoAccesoRuta {
    const sesion = obtenerSesionValida(ahoraMs);

    if (!sesion) {
        return {
            permitido: false,
            redirigirA: '/login',
            limpiarSesion: true,
        };
    }

    if (
        rolesPermitidos &&
        rolesPermitidos.length > 0 &&
        !rolesPermitidos.includes(sesion.usuario.rol)
    ) {
        return {
            permitido: false,
            redirigirA: '/',
            limpiarSesion: false,
        };
    }

    return {
        permitido: true,
        sesion,
    };
}

export function obtenerUsuarioActual(): IUsuarioSesion | null {
    if (typeof window === 'undefined' || !window.localStorage) {
        return null;
    }

    try {
        const token = window.localStorage.getItem('token');
        const guardado = window.localStorage.getItem('usuario');
        if (!token || !guardado) {
            return null;
        }
        const usuario = JSON.parse(guardado) as Partial<IUsuarioSesion>;
        if (
            !usuario ||
            typeof usuario !== 'object' ||
            !usuario.id ||
            !usuario.rol
        ) {
            return null;
        }

        const rolNormalizado = String(usuario.rol).toUpperCase() as RolUsuario;
        if (
            rolNormalizado !== 'ADMIN' &&
            rolNormalizado !== 'PRESTADOR' &&
            rolNormalizado !== 'USUARIO'
        ) {
            return null;
        }

        const idNumerico = Number(usuario.id);
        if (!Number.isInteger(idNumerico) || idNumerico <= 0) {
            return null;
        }

        return {
            id: idNumerico,
            nombre: String(usuario.nombre ?? ''),
            apellido: usuario.apellido ? String(usuario.apellido) : undefined,
            email: String(usuario.email ?? ''),
            rol: rolNormalizado,
            prestadorId:
                usuario.prestadorId !== undefined && usuario.prestadorId !== null
                    ? Number(usuario.prestadorId)
                    : undefined,
            debeCambiarPassword: Boolean(usuario.debeCambiarPassword),
        };
    } catch {
        return null;
    }
}

export function marcarPasswordCambiada(): void {
    const actual = obtenerUsuarioActual();
    if (!actual || typeof window === 'undefined' || !window.localStorage) {
        return;
    }
    const actualizado: IUsuarioSesion = {
        ...actual,
        debeCambiarPassword: false,
    };
    window.localStorage.setItem('usuario', JSON.stringify(actualizado));
    window.dispatchEvent(new Event(EVENTO_CAMBIO_SESION));
}

export function guardarSesionUsuario(
    token: string,
    usuario: IUsuarioSesion
): void {
    if (typeof window === 'undefined' || !window.localStorage) {
        return;
    }

    window.localStorage.setItem('token', token);
    window.localStorage.setItem('usuario', JSON.stringify(usuario));
    window.dispatchEvent(new Event(EVENTO_CAMBIO_SESION));
}

export function cerrarSesionUsuario(): void {
    if (typeof window === 'undefined' || !window.localStorage) {
        return;
    }

    window.localStorage.removeItem('token');
    window.localStorage.removeItem('usuario');
    window.dispatchEvent(new Event(EVENTO_CAMBIO_SESION));
}

export function esAdmin(usuario: IUsuarioSesion | null): boolean {
    return usuario?.rol === 'ADMIN';
}

export function esPrestador(usuario: IUsuarioSesion | null): boolean {
    return usuario?.rol === 'PRESTADOR';
}

export function esUsuarioFinal(usuario: IUsuarioSesion | null): boolean {
    return usuario?.rol === 'USUARIO';
}

export function puedeGestionarCatalogoPrestadores(
    usuario: IUsuarioSesion | null
): boolean {
    return esAdmin(usuario);
}

export function puedeAdministrarUsuarios(
    usuario: IUsuarioSesion | null
): boolean {
    return esAdmin(usuario);
}

export function puedeEditarPrestador(
    usuario: IUsuarioSesion | null,
    prestadorId: number
): boolean {
    if (!usuario) {
        return false;
    }
    if (usuario.rol === 'ADMIN') {
        return true;
    }
    if (usuario.rol === 'PRESTADOR') {
        const idPropio = Number(usuario.prestadorId ?? usuario.id);
        return Number.isInteger(idPropio) && idPropio === Number(prestadorId);
    }
    return false;
}

export function puedeEliminarPrestador(
    usuario: IUsuarioSesion | null
): boolean {
    return esAdmin(usuario);
}

export function puedeAgregarResena(
    usuario: IUsuarioSesion | null,
    prestadorId?: number
): boolean {
    if (!usuario) {
        return false;
    }
    if (usuario.rol === 'USUARIO' || usuario.rol === 'ADMIN') {
        return true;
    }
    if (usuario.rol === 'PRESTADOR') {
        const idPropio = Number(usuario.prestadorId ?? usuario.id);
        return prestadorId === undefined || idPropio !== Number(prestadorId);
    }
    return false;
}

export function obtenerRutaInicioPorRol(usuario: IUsuarioSesion): string {
    if (usuario.rol === 'ADMIN') {
        return '/prestadores';
    }
    if (usuario.rol === 'PRESTADOR') {
        const idPrestador = Number(usuario.prestadorId ?? 1);
        return `/prestadores/${Number.isInteger(idPrestador) && idPrestador > 0 ? idPrestador : 1}`;
    }
    return '/';
}

export function construirHeadersAutenticacion(
    usuario: IUsuarioSesion | null = obtenerUsuarioActual()
): Record<string, string> {
    if (!usuario) {
        return {};
    }

    const headers: Record<string, string> = {
        'x-usuario-id': String(usuario.id),
        'x-usuario-rol': usuario.rol,
    };

    if (usuario.prestadorId !== undefined) {
        headers['x-prestador-id'] = String(usuario.prestadorId);
    }

    if (typeof window !== 'undefined' && window.localStorage) {
        const token = window.localStorage.getItem('token');
        if (token) {
            headers['Authorization'] = `Bearer ${token}`;
        }
    }

    return headers;
}
