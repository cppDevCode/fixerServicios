import { NextFunction, Request, Response } from 'express';
import {
    RecaptchaService,
    recaptchaServiceSingleton,
} from '../service/recaptcha.service';

export type ServicioRecaptcha = Pick<RecaptchaService, 'verificarToken'>;

export function crearVerificarRecaptcha(
    servicio: ServicioRecaptcha = recaptchaServiceSingleton
) {
    return async (
        req: Request,
        res: Response,
        next: NextFunction
    ): Promise<void> => {
        if (process.env.NODE_ENV === 'test') {
            next();
            return;
        }

        const tokenRaw =
            req.body && typeof req.body === 'object'
                ? (req.body as Record<string, unknown>).recaptchaToken
                : undefined;

        if (typeof tokenRaw !== 'string' || tokenRaw.trim() === '') {
            res.status(400).json({
                code: 400,
                msg: 'Completá la verificación reCAPTCHA',
                data: null,
            });
            return;
        }

        try {
            const esValido = await servicio.verificarToken(tokenRaw.trim());
            if (!esValido) {
                res.status(400).json({
                    code: 400,
                    msg: 'La verificación reCAPTCHA no es válida o expiró. Intentá nuevamente',
                    data: null,
                });
                return;
            }

            next();
        } catch (error: unknown) {
            next(error);
        }
    };
}

export const verificarRecaptcha = crearVerificarRecaptcha();
