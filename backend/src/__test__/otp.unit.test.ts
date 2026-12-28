import bcrypt from 'bcryptjs';
import { describe, expect, it } from 'vitest';
import { TokenSeguridadRepository } from '../repository/tokenSeguridad.repository';
import {
    DURACION_OTP_MS,
    MAX_INTENTOS_OTP,
    OtpService,
} from '../service/otp.service';

describe('OtpService y TokenSeguridadRepository', () => {
    const crearServicioAislado = () => {
        const repo = new TokenSeguridadRepository();
        const service = new OtpService(repo);
        return { repo, service };
    };

    it('genera códigos de 6 dígitos, traduce REGISTRO/LOGIN a OTP_REGISTRO/OTP_LOGIN, guarda solo el hash bcrypt y vence en 10 minutos', async () => {
        const { repo, service } = crearServicioAislado();
        const ahora = new Date('2026-12-27T16:00:00.000Z');

        const otpRegistro = await service.generar(10, 'REGISTRO', ahora);
        const otpLogin = await service.generar(10, 'LOGIN', ahora);

        expect(otpRegistro.codigo).toMatch(/^\d{6}$/);
        expect(otpLogin.codigo).toMatch(/^\d{6}$/);
        expect(otpRegistro.expiraEn.getTime()).toBe(
            ahora.getTime() + DURACION_OTP_MS
        );

        const guardadoRegistro = await repo.findById(otpRegistro.tokenId);
        const guardadoLogin = await repo.findById(otpLogin.tokenId);

        expect(guardadoRegistro).not.toBeNull();
        expect(guardadoLogin).not.toBeNull();
        if (!guardadoRegistro || !guardadoLogin) {
            expect.unreachable('Los tokens deberían existir en el repositorio');
        }

        expect(guardadoRegistro.tipo).toBe('OTP_REGISTRO');
        expect(guardadoLogin.tipo).toBe('OTP_LOGIN');
        expect(guardadoRegistro.codigoHash).not.toBe(otpRegistro.codigo);
        expect(
            await bcrypt.compare(otpRegistro.codigo, guardadoRegistro.codigoHash)
        ).toBe(true);
        expect(guardadoRegistro.usadoEn).toBeNull();
        expect(guardadoRegistro.intentos).toBe(0);
    });

    it('al generar un nuevo OTP invalida los anteriores del mismo usuario y tipo sin afectar otros tipos ni usuarios', async () => {
        const { repo, service } = crearServicioAislado();
        const t0 = new Date('2026-12-27T16:00:00.000Z');
        const t1 = new Date('2026-12-27T16:01:00.000Z');

        const primeroLogin = await service.generar(1, 'LOGIN', t0);
        const registroMismoUsuario = await service.generar(1, 'REGISTRO', t0);
        const loginOtroUsuario = await service.generar(2, 'LOGIN', t0);

        const segundoLogin = await service.generar(1, 'LOGIN', t1);

        const tokenPrimero = await repo.findById(primeroLogin.tokenId);
        const tokenSegundo = await repo.findById(segundoLogin.tokenId);
        const tokenRegistro = await repo.findById(registroMismoUsuario.tokenId);
        const tokenOtroUsuario = await repo.findById(loginOtroUsuario.tokenId);

        expect(tokenPrimero?.usadoEn).toEqual(t1);
        expect(tokenSegundo?.usadoEn).toBeNull();
        expect(tokenRegistro?.usadoEn).toBeNull();
        expect(tokenOtroUsuario?.usadoEn).toBeNull();

        const verifSegundo = await service.verificar(
            1,
            'LOGIN',
            segundoLogin.codigo,
            new Date(t1.getTime() + 1000)
        );
        expect(verifSegundo).toEqual({
            valido: true,
            tokenId: segundoLogin.tokenId,
        });
    });

    it('verifica un código válido y marca usadoEn en el repositorio', async () => {
        const { repo, service } = crearServicioAislado();
        const tGeneracion = new Date('2026-12-27T16:00:00.000Z');
        const tVerificacion = new Date('2026-12-27T16:03:00.000Z');

        const { codigo, tokenId } = await service.generar(
            5,
            'REGISTRO',
            tGeneracion
        );

        const resultado = await service.verificar(
            5,
            'REGISTRO',
            codigo,
            tVerificacion
        );

        expect(resultado).toEqual({ valido: true, tokenId });

        const guardado = await repo.findById(tokenId);
        expect(guardado?.usadoEn).toEqual(tVerificacion);
    });

    it('rechaza con NO_EXISTE si no hay token para ese usuario y propósito', async () => {
        const { service } = crearServicioAislado();

        const resultado = await service.verificar(99, 'LOGIN', '123456');

        expect(resultado.valido).toBe(false);
        if (!resultado.valido) {
            expect(resultado.motivo).toBe('NO_EXISTE');
        }
    });

    it('rechaza con YA_USADO al intentar reutilizar un código ya verificado', async () => {
        const { service } = crearServicioAislado();
        const t0 = new Date('2026-12-27T16:00:00.000Z');

        const { codigo } = await service.generar(3, 'REGISTRO', t0);
        const primero = await service.verificar(
            3,
            'REGISTRO',
            codigo,
            new Date(t0.getTime() + 60_000)
        );
        expect(primero.valido).toBe(true);

        const segundo = await service.verificar(
            3,
            'REGISTRO',
            codigo,
            new Date(t0.getTime() + 120_000)
        );

        expect(segundo.valido).toBe(false);
        if (!segundo.valido) {
            expect(segundo.motivo).toBe('YA_USADO');
        }
    });

    it('rechaza con EXPIRADO si el código superó los 10 minutos de vigencia', async () => {
        const { service } = crearServicioAislado();
        const t0 = new Date('2026-12-27T16:00:00.000Z');
        const tExpirado = new Date(t0.getTime() + DURACION_OTP_MS + 1);

        const { codigo } = await service.generar(4, 'LOGIN', t0);
        const resultado = await service.verificar(4, 'LOGIN', codigo, tExpirado);

        expect(resultado.valido).toBe(false);
        if (!resultado.valido) {
            expect(resultado.motivo).toBe('EXPIRADO');
        }
    });

    it('suma un intento en cada fallo y rechaza con INTENTOS_AGOTADOS tras 5 intentos fallidos incluso con el código correcto', async () => {
        const { repo, service } = crearServicioAislado();
        const t0 = new Date('2026-12-27T16:00:00.000Z');
        const tCheck = new Date('2026-12-27T16:02:00.000Z');

        const { codigo, tokenId } = await service.generar(7, 'LOGIN', t0);
        const codigoIncorrecto = codigo === '000000' ? '999999' : '000000';

        for (let intento = 1; intento < MAX_INTENTOS_OTP; intento++) {
            const res = await service.verificar(
                7,
                'LOGIN',
                codigoIncorrecto,
                tCheck
            );
            expect(res.valido).toBe(false);
            if (!res.valido) {
                expect(res.motivo).toBe('CODIGO_INCORRECTO');
                expect(res.intentosRestantes).toBe(MAX_INTENTOS_OTP - intento);
            }
        }

        // 5to intento fallido -> alcanza el máximo
        const quintoFallo = await service.verificar(
            7,
            'LOGIN',
            codigoIncorrecto,
            tCheck
        );
        expect(quintoFallo.valido).toBe(false);
        if (!quintoFallo.valido) {
            expect(quintoFallo.motivo).toBe('INTENTOS_AGOTADOS');
            expect(quintoFallo.intentosRestantes).toBe(0);
        }

        const guardado = await repo.findById(tokenId);
        expect(guardado?.intentos).toBe(MAX_INTENTOS_OTP);
        expect(guardado?.usadoEn).toBeNull();

        // 6to intento, incluso con el código correcto, sigue rechazado
        const sextoConCorrecto = await service.verificar(
            7,
            'LOGIN',
            codigo,
            tCheck
        );
        expect(sextoConCorrecto.valido).toBe(false);
        if (!sextoConCorrecto.valido) {
            expect(sextoConCorrecto.motivo).toBe('INTENTOS_AGOTADOS');
            expect(sextoConCorrecto.intentosRestantes).toBe(0);
        }
    });
});
