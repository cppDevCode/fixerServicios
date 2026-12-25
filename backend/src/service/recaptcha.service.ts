const URL_VERIFICACION_RECAPTCHA =
    'https://www.google.com/recaptcha/api/siteverify';
const TIMEOUT_RECAPTCHA_MS = 5000;
const ERRORES_CONFIGURACION_SECRETO: ReadonlySet<string> = new Set([
    'missing-input-secret',
    'invalid-input-secret',
]);

export type FetchFn = typeof fetch;

interface IRespuestaRecaptcha {
    success?: unknown;
    'error-codes'?: unknown;
}

export class ErrorRecaptchaNoDisponible extends Error {
    public readonly statusCode = 503;

    constructor(message: string) {
        super(message);
        this.name = 'ErrorRecaptchaNoDisponible';
    }
}

export class RecaptchaService {
    constructor(private readonly fetchFn: FetchFn = fetch) {}

    public async verificarToken(token: string): Promise<boolean> {
        if (typeof token !== 'string' || token.trim() === '') {
            return false;
        }

        const secreto = process.env.RECAPTCHA_SECRET_KEY?.trim();
        if (!secreto) {
            throw new ErrorRecaptchaNoDisponible(
                'El servicio de verificación reCAPTCHA no está configurado'
            );
        }

        const cuerpo = new URLSearchParams({
            secret: secreto,
            response: token.trim(),
        });

        const controlador = new AbortController();
        const temporizador = setTimeout(() => {
            controlador.abort();
        }, TIMEOUT_RECAPTCHA_MS);

        let respuesta: Response;
        try {
            respuesta = await this.fetchFn(URL_VERIFICACION_RECAPTCHA, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                },
                body: cuerpo.toString(),
                signal: controlador.signal,
            });
        } catch {
            throw new ErrorRecaptchaNoDisponible(
                'No se pudo contactar al servicio de verificación reCAPTCHA'
            );
        } finally {
            clearTimeout(temporizador);
        }

        if (!respuesta.ok) {
            throw new ErrorRecaptchaNoDisponible(
                'El servicio de verificación reCAPTCHA devolvió una respuesta inválida'
            );
        }

        let datos: unknown;
        try {
            datos = await respuesta.json();
        } catch {
            throw new ErrorRecaptchaNoDisponible(
                'La respuesta del servicio de verificación reCAPTCHA no es JSON válido'
            );
        }

        if (!datos || typeof datos !== 'object') {
            throw new ErrorRecaptchaNoDisponible(
                'La respuesta del servicio de verificación reCAPTCHA tiene un formato inválido'
            );
        }

        const registro = datos as IRespuestaRecaptcha;
        const codigosError = Array.isArray(registro['error-codes'])
            ? registro['error-codes']
            : [];

        if (
            codigosError.some(
                (codigo) =>
                    typeof codigo === 'string' &&
                    ERRORES_CONFIGURACION_SECRETO.has(codigo)
            )
        ) {
            throw new ErrorRecaptchaNoDisponible(
                'La clave secreta de reCAPTCHA es inválida o está ausente'
            );
        }

        return registro.success === true;
    }
}

export const recaptchaServiceSingleton = new RecaptchaService();
