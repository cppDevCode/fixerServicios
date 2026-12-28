import { createHash } from 'node:crypto';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Servidor } from '../core/Servidor';
import { TokenSeguridadRepository } from '../repository/tokenSeguridad.repository';
import { UbicacionRepository } from '../repository/ubicacion.repository';
import { UsuarioRepository } from '../repository/usuario.repository';
import { EmailService, emailServiceSingleton } from '../service/email.service';
import { OtpService } from '../service/otp.service';
import { compararPassword } from '../service/password.service';
import {
    DURACION_BLOQUEO_MS,
    DURACION_RESET_PASSWORD_MS,
    ESPERA_MINIMA_RECUPERACION_PASSWORD_MS,
    ErrorValidacionUsuario,
    UsuarioService,
} from '../service/usuario.service';

const crearRespuestaCorreoSimulada = (destinatario: string, linkReset: string) => ({
    para: destinatario,
    asunto: 'Restablecimiento de contraseña',
    cuerpoTexto: linkReset,
    cuerpoHtml: linkReset,
    passwordTemporal: '',
    tipo: 'RECUPERACION_PASSWORD' as const,
    linkRecuperacion: linkReset,
    enviadoEn: new Date().toISOString(),
    modo: 'simulado' as const,
});

const extraerTokenDeLink = (link: string): string => {
    const url = new URL(link);
    return url.searchParams.get('token') ?? '';
};

describe('Recuperación de contraseña por link (TokenSeguridad + EmailService)', () => {
    const crearContextoAislado = () => {
        const repo = new UsuarioRepository();
        const ubicacionRepo = new UbicacionRepository();
        const tokenRepo = new TokenSeguridadRepository();
        const otpService = new OtpService(tokenRepo);
        const emailService = new EmailService();
        const service = new UsuarioService(
            repo,
            ubicacionRepo,
            otpService,
            emailService,
            tokenRepo
        );
        return { repo, tokenRepo, emailService, service };
    };

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllEnvs();
    });

    it('solicitarRecuperacionPassword guarda solo el hash SHA-256 con vencimiento de 30 min, envía el link con FRONTEND_URL y respeta cooldown de 60s e invalidación de anteriores', async () => {
        vi.stubEnv('FRONTEND_URL', 'https://fixer.example.com');
        const { tokenRepo, emailService, service } = crearContextoAislado();
        const t0 = new Date('2026-12-28T14:00:00.000Z').getTime();

        const linksEnviados: string[] = [];
        const spyCorreo = vi
            .spyOn(emailService, 'enviarLinkRecuperacion')
            .mockImplementation(async (datos) => {
                linksEnviados.push(datos.linkReset);
                return crearRespuestaCorreoSimulada(
                    datos.destinatario,
                    datos.linkReset
                );
            });

        try {
            // Usuario inexistente -> mismo mensaje genérico sin enviar correo
            const resInexistente = await service.solicitarRecuperacionPassword(
                'noexiste@example.com',
                t0
            );
            expect(spyCorreo).not.toHaveBeenCalled();

            // Usuario existente -> genera token de 32 bytes (64 hex), guarda solo SHA-256 y envía link
            const resOk = await service.solicitarRecuperacionPassword(
                'berta@example.com',
                t0
            );
            expect(resOk.mensaje).toBe(resInexistente.mensaje);
            expect(spyCorreo).toHaveBeenCalledTimes(1);
            expect(linksEnviados).toHaveLength(1);
            expect(linksEnviados[0]).toMatch(
                /^https:\/\/fixer\.example\.com\/restablecer-password\?token=[a-f0-9]{64}$/
            );

            const primerTokenPlano = extraerTokenDeLink(linksEnviados[0]);
            const primerHashEsperado = createHash('sha256')
                .update(primerTokenPlano)
                .digest('hex');

            const tokensTrasPrimero = await tokenRepo.findByUsuarioYTipo(
                3,
                'RESET_PASSWORD'
            );
            expect(tokensTrasPrimero).toHaveLength(1);
            expect(tokensTrasPrimero[0].codigoHash).toBe(primerHashEsperado);
            expect(tokensTrasPrimero[0].codigoHash).not.toBe(primerTokenPlano);
            expect(tokensTrasPrimero[0].expiraEn.getTime()).toBe(
                t0 + DURACION_RESET_PASSWORD_MS
            );
            expect(tokensTrasPrimero[0].usadoEn).toBeNull();

            // Antes de 60 segundos -> no genera ni envía otro
            const resDentroCooldown =
                await service.solicitarRecuperacionPassword(
                    'berta@example.com',
                    t0 + 30_000
                );
            expect(resDentroCooldown.mensaje).toBe(resInexistente.mensaje);
            expect(spyCorreo).toHaveBeenCalledTimes(1);
            expect(
                await tokenRepo.findByUsuarioYTipo(3, 'RESET_PASSWORD')
            ).toHaveLength(1);

            // Pasados 60 segundos -> invalida el anterior y genera uno nuevo
            const t1 = t0 + ESPERA_MINIMA_RECUPERACION_PASSWORD_MS + 1000;
            await service.solicitarRecuperacionPassword(
                'berta@example.com',
                t1
            );
            expect(spyCorreo).toHaveBeenCalledTimes(2);

            const tokensTrasSegundo = await tokenRepo.findByUsuarioYTipo(
                3,
                'RESET_PASSWORD'
            );
            expect(tokensTrasSegundo).toHaveLength(2);
            expect(tokensTrasSegundo[0].usadoEn).toEqual(new Date(t1));
            expect(tokensTrasSegundo[1].usadoEn).toBeNull();
        } finally {
            spyCorreo.mockRestore();
        }
    });

    it('solicitarRecuperacionPassword responde el mismo mensaje genérico si falla el envío de correo', async () => {
        const { emailService, service } = crearContextoAislado();
        const t0 = new Date('2026-12-28T14:00:00.000Z').getTime();

        const resInexistente = await service.solicitarRecuperacionPassword(
            'fantasma@example.com',
            t0
        );

        const spyFallo = vi
            .spyOn(emailService, 'enviarLinkRecuperacion')
            .mockRejectedValueOnce(new Error('SMTP caído'));

        try {
            const resFallo = await service.solicitarRecuperacionPassword(
                'berta@example.com',
                t0
            );
            expect(spyFallo).toHaveBeenCalledTimes(1);
            expect(resFallo.mensaje).toBe(resInexistente.mensaje);
        } finally {
            spyFallo.mockRestore();
        }
    });

    it('restablecerPasswordPorToken rechaza con 400 genérico tokens inexistentes, vencidos o ya usados, valida longitud y limpia bloqueo/intentos/debeCambiarPassword', async () => {
        const { repo, tokenRepo, emailService, service } =
            crearContextoAislado();
        const t0 = new Date('2026-12-28T14:00:00.000Z').getTime();

        // Dejar usuario 2 bloqueado, con intentos fallidos y debeCambiarPassword activo
        await repo.update(2, {
            intentosFallidosPassword: 3,
            bloqueadoHasta: new Date(t0 + DURACION_BLOQUEO_MS).toISOString(),
            debeCambiarPassword: true,
        });

        let linkGenerado = '';
        const spyCorreo = vi
            .spyOn(emailService, 'enviarLinkRecuperacion')
            .mockImplementationOnce(async (datos) => {
                linkGenerado = datos.linkReset;
                return crearRespuestaCorreoSimulada(
                    datos.destinatario,
                    datos.linkReset
                );
            });

        try {
            await service.solicitarRecuperacionPassword(
                'carlos@example.com',
                t0
            );
            expect(spyCorreo).toHaveBeenCalledTimes(1);
        } finally {
            spyCorreo.mockRestore();
        }

        const tokenValido = extraerTokenDeLink(linkGenerado);

        // Token inexistente -> ErrorValidacionUsuario (400) genérico
        await expect(
            service.restablecerPasswordPorToken(
                'token_inexistente_123',
                'NuevaClave2026!',
                t0 + 1000
            )
        ).rejects.toThrow(ErrorValidacionUsuario);

        // Token vencido (> 30 min) -> ErrorValidacionUsuario (400) genérico
        await expect(
            service.restablecerPasswordPorToken(
                tokenValido,
                'NuevaClave2026!',
                t0 + DURACION_RESET_PASSWORD_MS + 1
            )
        ).rejects.toThrow(
            'El enlace de restablecimiento es inválido o ha expirado'
        );

        // Contraseña menor a 6 caracteres -> 400 sin consumir el token
        await expect(
            service.restablecerPasswordPorToken(tokenValido, '123', t0 + 1000)
        ).rejects.toThrow('La contraseña debe tener al menos 6 caracteres');

        // Restablecimiento exitoso
        const tReset = t0 + 5000;
        const res = await service.restablecerPasswordPorToken(
            tokenValido,
            'ClaveRestablecida2026!',
            tReset
        );
        expect(res.mensaje).toBe('Contraseña restablecida exitosamente');

        const usuarioActualizado = await repo.findById(2);
        expect(usuarioActualizado).toBeDefined();
        if (!usuarioActualizado) {
            expect.unreachable('El usuario debería existir');
        }
        expect(usuarioActualizado.passwordHash).not.toBe(
            'ClaveRestablecida2026!'
        );
        expect(
            await compararPassword(
                'ClaveRestablecida2026!',
                usuarioActualizado.passwordHash
            )
        ).toBe(true);
        expect(usuarioActualizado.intentosFallidosPassword).toBe(0);
        expect(usuarioActualizado.bloqueadoHasta).toBeUndefined();
        expect(usuarioActualizado.debeCambiarPassword).toBe(false);

        const ultimoToken = await tokenRepo.findUltimoPorUsuarioYTipo(
            2,
            'RESET_PASSWORD'
        );
        expect(ultimoToken?.usadoEn).toEqual(new Date(tReset));

        // Reutilizar el token ya usado -> 400 genérico
        await expect(
            service.restablecerPasswordPorToken(
                tokenValido,
                'OtraClaveMas2026!',
                tReset + 1000
            )
        ).rejects.toThrow(
            'El enlace de restablecimiento es inválido o ha expirado'
        );
    });

    it('endpoints POST /api/v1/auth/recuperar-password y POST /api/v1/auth/restablecer-password ejecutan el flujo HTTP completo', async () => {
        const app = new Servidor().obtenerApp();
        const emailPrueba = `reset.http.${Date.now()}@example.com`;

        // Crear usuario aislado para el flujo HTTP (mockeando OTP de registro)
        const spyRegistro = vi
            .spyOn(emailServiceSingleton, 'enviarCodigoOtp')
            .mockResolvedValueOnce({
                para: emailPrueba,
                asunto: 'OTP',
                cuerpoTexto: '123456',
                cuerpoHtml: '123456',
                passwordTemporal: '',
                tipo: 'OTP_REGISTRO',
                codigoOtp: '123456',
                enviadoEn: new Date().toISOString(),
                modo: 'simulado',
            });

        try {
            await request(app)
                .post('/api/v1/usuarios')
                .send({
                    nombre: 'Valeria',
                    apellido: 'Reset',
                    email: emailPrueba,
                    password: 'claveOriginal123',
                    preguntaSecreta: '¿Mascota?',
                    respuestaSecreta: 'Coco',
                    esPrestador: false,
                })
                .expect(201);
        } finally {
            spyRegistro.mockRestore();
        }

        // Email inexistente -> 200 con mensaje genérico
        const resNoExiste = await request(app)
            .post('/api/v1/auth/recuperar-password')
            .send({ email: 'no.existe.reset@example.com' })
            .expect(200);

        // Email existente -> 200 con mismo mensaje genérico y envío de link
        let linkCapturado = '';
        const spyLink = vi
            .spyOn(emailServiceSingleton, 'enviarLinkRecuperacion')
            .mockImplementationOnce(async (datos) => {
                linkCapturado = datos.linkReset;
                return crearRespuestaCorreoSimulada(
                    datos.destinatario,
                    datos.linkReset
                );
            });

        let resExiste;
        try {
            resExiste = await request(app)
                .post('/api/v1/auth/recuperar-password')
                .send({ email: emailPrueba })
                .expect(200);

            expect(spyLink).toHaveBeenCalledTimes(1);
        } finally {
            spyLink.mockRestore();
        }

        expect(resExiste.body.msg).toBe(resNoExiste.body.msg);
        const tokenPlano = extraerTokenDeLink(linkCapturado);
        expect(tokenPlano).toMatch(/^[a-f0-9]{64}$/);

        // Token inexistente -> 400 genérico
        const resInvalido = await request(app)
            .post('/api/v1/auth/restablecer-password')
            .send({ token: 'invalido', nuevaPassword: 'nuevaClaveValida1' })
            .expect(400);
        expect(resInvalido.body.code).toBe(400);

        // Contraseña corta -> 400
        await request(app)
            .post('/api/v1/auth/restablecer-password')
            .send({ token: tokenPlano, nuevaPassword: '123' })
            .expect(400);

        // Token válido -> 200
        await request(app)
            .post('/api/v1/auth/restablecer-password')
            .send({
                token: tokenPlano,
                nuevaPassword: 'nuevaClaveValida1',
            })
            .expect(200);

        // Reuso del token -> 400 con el mismo mensaje genérico
        const resReuso = await request(app)
            .post('/api/v1/auth/restablecer-password')
            .send({
                token: tokenPlano,
                nuevaPassword: 'otraClaveValida2',
            })
            .expect(400);
        expect(resReuso.body.msg).toBe(resInvalido.body.msg);

        // Confirmar que la contraseña anterior ya no funciona y la nueva sí (mockeando OTP de login)
        await request(app)
            .post('/api/v1/auth/login')
            .send({ email: emailPrueba, password: 'claveOriginal123' })
            .expect(401);

        const spyLoginOtp = vi
            .spyOn(emailServiceSingleton, 'enviarCodigoOtp')
            .mockResolvedValueOnce({
                para: emailPrueba,
                asunto: 'OTP',
                cuerpoTexto: '654321',
                cuerpoHtml: '654321',
                passwordTemporal: '',
                tipo: 'OTP_LOGIN',
                codigoOtp: '654321',
                enviadoEn: new Date().toISOString(),
                modo: 'simulado',
            });

        try {
            await request(app)
                .post('/api/v1/auth/login')
                .send({ email: emailPrueba, password: 'nuevaClaveValida1' })
                .expect(200);
        } finally {
            spyLoginOtp.mockRestore();
        }
    });
});
