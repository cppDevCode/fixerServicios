import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    ErrorRecaptchaNoDisponible,
    FetchFn,
    RecaptchaService,
} from '../service/recaptcha.service';

describe('RecaptchaService', () => {
    const secretoOriginal = process.env.RECAPTCHA_SECRET_KEY;

    beforeEach(() => {
        process.env.RECAPTCHA_SECRET_KEY = 'secreto_test_recaptcha';
    });

    afterEach(() => {
        if (secretoOriginal === undefined) {
            delete process.env.RECAPTCHA_SECRET_KEY;
        } else {
            process.env.RECAPTCHA_SECRET_KEY = secretoOriginal;
        }
        vi.restoreAllMocks();
    });

    it('devuelve false y no llama a fetch cuando el token está vacío', async () => {
        const fetchMock = vi.fn<FetchFn>();
        const service = new RecaptchaService(fetchMock);

        expect(await service.verificarToken('')).toBe(false);
        expect(await service.verificarToken('   ')).toBe(false);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('devuelve true cuando Google responde success true y envía URL, secret y token correctos', async () => {
        const fetchMock = vi.fn<FetchFn>().mockResolvedValue(
            new Response(JSON.stringify({ success: true }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            })
        );
        const service = new RecaptchaService(fetchMock);

        const resultado = await service.verificarToken('token_valido_123');

        expect(resultado).toBe(true);
        expect(fetchMock).toHaveBeenCalledTimes(1);

        const [url, opciones] = fetchMock.mock.calls[0];
        expect(url).toBe('https://www.google.com/recaptcha/api/siteverify');
        expect(opciones?.method).toBe('POST');
        expect(opciones?.headers).toEqual({
            'Content-Type': 'application/x-www-form-urlencoded',
        });

        const params = new URLSearchParams(String(opciones?.body ?? ''));
        expect(params.get('secret')).toBe('secreto_test_recaptcha');
        expect(params.get('response')).toBe('token_valido_123');
    });

    it('devuelve false cuando Google rechaza el token con success false', async () => {
        const fetchMock = vi.fn<FetchFn>().mockResolvedValue(
            new Response(
                JSON.stringify({
                    success: false,
                    'error-codes': ['invalid-input-response'],
                }),
                {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' },
                }
            )
        );
        const service = new RecaptchaService(fetchMock);

        const resultado = await service.verificarToken('token_invalido');

        expect(resultado).toBe(false);
    });

    it('lanza ErrorRecaptchaNoDisponible si falta la clave secreta', async () => {
        delete process.env.RECAPTCHA_SECRET_KEY;
        const fetchMock = vi.fn<FetchFn>();
        const service = new RecaptchaService(fetchMock);

        await expect(
            service.verificarToken('token_valido_123')
        ).rejects.toThrow(ErrorRecaptchaNoDisponible);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('lanza ErrorRecaptchaNoDisponible ante un error de red', async () => {
        const fetchMock = vi
            .fn<FetchFn>()
            .mockRejectedValue(new Error('Fallo de red simulado'));
        const service = new RecaptchaService(fetchMock);

        await expect(
            service.verificarToken('token_valido_123')
        ).rejects.toThrow(ErrorRecaptchaNoDisponible);
    });

    it('lanza ErrorRecaptchaNoDisponible cuando Google responde invalid-input-secret', async () => {
        const fetchMock = vi.fn<FetchFn>().mockResolvedValue(
            new Response(
                JSON.stringify({
                    success: false,
                    'error-codes': ['invalid-input-secret'],
                }),
                {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' },
                }
            )
        );
        const service = new RecaptchaService(fetchMock);

        await expect(
            service.verificarToken('token_valido_123')
        ).rejects.toThrow(ErrorRecaptchaNoDisponible);
    });
});
