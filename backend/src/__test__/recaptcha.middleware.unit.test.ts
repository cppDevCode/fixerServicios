import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { errorHandler } from '../middlewares/errorHandler';
import {
    crearVerificarRecaptcha,
    ServicioRecaptcha,
} from '../middlewares/recaptcha.middleware';
import { ErrorRecaptchaNoDisponible } from '../service/recaptcha.service';

describe('recaptcha.middleware', () => {
    const crearAppPrueba = (servicio: ServicioRecaptcha) => {
        const app = express();
        app.use(express.json());
        app.post('/prueba', crearVerificarRecaptcha(servicio), (req, res) => {
            void req;
            res.status(200).json({ code: 200, msg: 'Ok', data: { paso: true } });
        });
        app.use(errorHandler);
        return app;
    };

    afterEach(() => {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
    });

    it('con NODE_ENV test deja pasar sin token y no llama al servicio', async () => {
        vi.stubEnv('NODE_ENV', 'test');
        const verificarToken = vi.fn<(token: string) => Promise<boolean>>();
        const app = crearAppPrueba({ verificarToken });

        const res = await request(app).post('/prueba').send({}).expect(200);

        expect(res.body.data).toEqual({ paso: true });
        expect(verificarToken).not.toHaveBeenCalled();
    });

    it('con NODE_ENV development y sin token responde 400 y no llama al servicio', async () => {
        vi.stubEnv('NODE_ENV', 'development');
        const verificarToken = vi.fn<(token: string) => Promise<boolean>>();
        const app = crearAppPrueba({ verificarToken });

        const res = await request(app).post('/prueba').send({}).expect(400);

        expect(res.body).toEqual({
            code: 400,
            msg: 'Completá la verificación reCAPTCHA',
            data: null,
        });
        expect(verificarToken).not.toHaveBeenCalled();
    });

    it('responde 400 cuando el servicio rechaza el token', async () => {
        vi.stubEnv('NODE_ENV', 'development');
        const verificarToken = vi
            .fn<(token: string) => Promise<boolean>>()
            .mockResolvedValue(false);
        const app = crearAppPrueba({ verificarToken });

        const res = await request(app)
            .post('/prueba')
            .send({ recaptchaToken: 'token_rechazado' })
            .expect(400);

        expect(res.body).toEqual({
            code: 400,
            msg: 'La verificación reCAPTCHA no es válida o expiró. Intentá nuevamente',
            data: null,
        });
        expect(verificarToken).toHaveBeenCalledWith('token_rechazado');
    });

    it('llega a la ruta cuando el token es válido y el servicio recibe ese token', async () => {
        vi.stubEnv('NODE_ENV', 'development');
        const verificarToken = vi
            .fn<(token: string) => Promise<boolean>>()
            .mockResolvedValue(true);
        const app = crearAppPrueba({ verificarToken });

        const res = await request(app)
            .post('/prueba')
            .send({ recaptchaToken: 'token_valido_abc' })
            .expect(200);

        expect(res.body.data).toEqual({ paso: true });
        expect(verificarToken).toHaveBeenCalledTimes(1);
        expect(verificarToken).toHaveBeenCalledWith('token_valido_abc');
    });

    it('responde 503 si el servicio lanza ErrorRecaptchaNoDisponible', async () => {
        vi.stubEnv('NODE_ENV', 'development');
        const verificarToken = vi
            .fn<(token: string) => Promise<boolean>>()
            .mockRejectedValue(
                new ErrorRecaptchaNoDisponible(
                    'No se pudo contactar al servicio de verificación reCAPTCHA'
                )
            );
        const app = crearAppPrueba({ verificarToken });

        const res = await request(app)
            .post('/prueba')
            .send({ recaptchaToken: 'token_valido_abc' })
            .expect(503);

        expect(res.body).toEqual({
            code: 503,
            msg: 'No se pudo contactar al servicio de verificación reCAPTCHA',
            data: null,
        });
    });
});
