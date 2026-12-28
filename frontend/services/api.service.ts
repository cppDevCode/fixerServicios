import { cerrarSesionUsuario } from './sesion.service';

const RUTAS_AUTH_PUBLICAS = [
    '/auth/login',
    '/auth/verificar-otp',
    '/auth/reenviar-otp',
    '/auth/recuperar-password',
    '/auth/restablecer-password',
];

export type RedirigirLoginFn = () => void;

const redirigirALoginPorDefecto: RedirigirLoginFn = () => {
    if (typeof window !== 'undefined' && window.location) {
        if (window.location.pathname !== '/login') {
            window.location.assign('/login');
        }
    }
};

function extraerHeaderAutorizacion(headers?: HeadersInit): string | null {
    if (!headers) {
        return null;
    }

    if (headers instanceof Headers) {
        return headers.get('Authorization') ?? headers.get('authorization');
    }

    if (Array.isArray(headers)) {
        const entrada = headers.find(
            ([clave]) => clave.toLowerCase() === 'authorization'
        );
        return entrada ? entrada[1] : null;
    }

    for (const [clave, valor] of Object.entries(headers)) {
        if (clave.toLowerCase() === 'authorization') {
            return valor;
        }
    }

    return null;
}

function esRutaAuthPublica(url: string): boolean {
    const urlNormalizada = url.toLowerCase();
    return RUTAS_AUTH_PUBLICAS.some((ruta) => urlNormalizada.includes(ruta));
}

function esErrorPasswordActualIncorrecta(body: unknown): boolean {
    if (!body || typeof body !== 'object') {
        return false;
    }

    const registro = body as {
        msg?: unknown;
        msj?: unknown;
        data?: unknown;
    };

    if (
        registro.data &&
        typeof registro.data === 'object' &&
        'intentosRestantes' in registro.data
    ) {
        return true;
    }

    const mensaje = String(registro.msg ?? registro.msj ?? '').toLowerCase();
    return mensaje.includes('contraseña actual');
}

export async function fetchAutenticado(
    url: string,
    init?: RequestInit,
    redirigirALogin: RedirigirLoginFn = redirigirALoginPorDefecto
): Promise<Response> {
    const respuesta =
        init !== undefined ? await fetch(url, init) : await fetch(url);

    if (respuesta.status !== 401) {
        return respuesta;
    }

    if (esRutaAuthPublica(url)) {
        return respuesta;
    }

    const headerAuth = extraerHeaderAutorizacion(init?.headers);
    if (!headerAuth || !/^Bearer\s+\S+/i.test(headerAuth.trim())) {
        return respuesta;
    }

    let body: unknown = null;
    try {
        if (typeof respuesta.clone === 'function') {
            body = await respuesta.clone().json();
        }
    } catch {
        body = null;
    }

    if (esErrorPasswordActualIncorrecta(body)) {
        return respuesta;
    }

    cerrarSesionUsuario();
    redirigirALogin();
    return respuesta;
}
