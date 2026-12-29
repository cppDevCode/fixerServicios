import { createHash } from 'node:crypto';
import net from 'node:net';
import request from 'supertest';
import {
    afterAll,
    afterEach,
    beforeAll,
    describe,
    expect,
    it,
    vi,
} from 'vitest';
import { prisma } from '../config/database';
import { PrismaTokenSeguridadRepository } from '../repository/tokenSeguridad.repository';
import { PrismaUsuarioRepository } from '../repository/usuario.repository';
import { emailServiceSingleton } from '../service/email.service';
import { MAX_INTENTOS_OTP, otpServiceSingleton } from '../service/otp.service';
import {
    compararPassword,
    hashearPassword,
} from '../service/password.service';
import { crearApp } from './helpers/crearApp';

function verificarPuertoPostgresDisponible(
    host = '127.0.0.1',
    port = 5432,
    timeoutMs = 350
): Promise<boolean> {
    return new Promise((resolve) => {
        const socket = new net.Socket();
        let finalizado = false;

        const cerrar = (disponible: boolean) => {
            if (finalizado) return;
            finalizado = true;
            socket.destroy();
            resolve(disponible);
        };

        socket.setTimeout(timeoutMs);
        socket.once('connect', () => cerrar(true));
        socket.once('timeout', () => cerrar(false));
        socket.once('error', () => cerrar(false));
        socket.connect(port, host);
    });
}

function extraerTokenDeLink(link: string): string {
    const url = new URL(link);
    return url.searchParams.get('token') ?? '';
}

describe('Persistencia Real en PostgreSQL (Prisma) — TokenSeguridad, OTP y Recuperación', async () => {
    const postgresDisponible = await verificarPuertoPostgresDisponible();

    describe.skipIf(!postgresDisponible)(
        'Operaciones SQL reales contra PostgreSQL (USE_POSTGRES=true)',
        () => {
            const app = crearApp();
            const usuarioRepo = new PrismaUsuarioRepository();
            const tokenRepo = new PrismaTokenSeguridadRepository();
            const valorPrevioUsePostgres = process.env.USE_POSTGRES;
            const usuariosCreadosIds: number[] = [];

            const crearUsuarioTemporal = async (
                sufijo: string,
                passwordPlana: string = 'ClaveToken!2026'
            ) => {
                const email = `token.pg.${sufijo}.${Date.now()}@example.com`;
                const usuario = await usuarioRepo.create({
                    nombre: 'Test',
                    apellido: 'Token',
                    email,
                    passwordHash: await hashearPassword(passwordPlana),
                    rol: 'USUARIO',
                    emailVerificado: true,
                    preguntaSecreta: '¿Mascota?',
                    respuestaSecretaHash: 'Milo',
                });
                usuariosCreadosIds.push(usuario.id);
                return usuario;
            };

            beforeAll(() => {
                process.env.USE_POSTGRES = 'true';
            });

            afterEach(async () => {
                vi.restoreAllMocks();

                while (usuariosCreadosIds.length > 0) {
                    const usuarioId = usuariosCreadosIds.pop();
                    if (usuarioId !== undefined) {
                        await prisma.usuario.deleteMany({
                            where: { id: usuarioId },
                        });
                    }
                }
            });

            afterAll(async () => {
                if (valorPrevioUsePostgres === undefined) {
                    delete process.env.USE_POSTGRES;
                } else {
                    process.env.USE_POSTGRES = valorPrevioUsePostgres;
                }
                await prisma.$disconnect();
            });

            it('persiste, consulta, invalida activos por usuario/tipo y borra tokens en cascada al eliminar el usuario', async () => {
                const usuario = await crearUsuarioTemporal('crud-cascade');
                const t0 = new Date('2026-12-29T15:00:00.000Z');
                const t1 = new Date('2026-12-29T15:01:00.000Z');
                const expiraEn = new Date(t0.getTime() + 10 * 60 * 1000);

                const otp1 = await tokenRepo.create({
                    usuarioId: usuario.id,
                    tipo: 'OTP_LOGIN',
                    codigoHash: 'hash_otp_1',
                    expiraEn,
                    createdAt: t0,
                });
                const otp2 = await tokenRepo.create({
                    usuarioId: usuario.id,
                    tipo: 'OTP_LOGIN',
                    codigoHash: 'hash_otp_2',
                    expiraEn,
                    createdAt: t1,
                });
                const resetHash = createHash('sha256')
                    .update(`reset-cascade-${Date.now()}`)
                    .digest('hex');
                const resetToken = await tokenRepo.create({
                    usuarioId: usuario.id,
                    tipo: 'RESET_PASSWORD',
                    codigoHash: resetHash,
                    expiraEn,
                    createdAt: t0,
                });

                expect(await tokenRepo.findById(otp1.id)).toMatchObject({
                    id: otp1.id,
                    usuarioId: usuario.id,
                    tipo: 'OTP_LOGIN',
                    codigoHash: 'hash_otp_1',
                    usadoEn: null,
                    intentos: 0,
                });

                const todosOtpLogin = await tokenRepo.findByUsuarioYTipo(
                    usuario.id,
                    'OTP_LOGIN'
                );
                expect(todosOtpLogin.map((t) => t.id)).toEqual([
                    otp1.id,
                    otp2.id,
                ]);

                const ultimoOtpLogin = await tokenRepo.findUltimoPorUsuarioYTipo(
                    usuario.id,
                    'OTP_LOGIN'
                );
                expect(ultimoOtpLogin?.id).toBe(otp2.id);

                const resetPorHash = await tokenRepo.findByCodigoHashYTipo(
                    resetHash,
                    'RESET_PASSWORD'
                );
                expect(resetPorHash?.id).toBe(resetToken.id);

                // Invalidar solo los OTP_LOGIN activos sin tocar RESET_PASSWORD
                const fechaInv = new Date('2026-12-29T15:02:00.000Z');
                const invalidados =
                    await tokenRepo.invalidarActivosPorUsuarioYTipo(
                        usuario.id,
                        'OTP_LOGIN',
                        fechaInv
                    );
                expect(invalidados).toBe(2);
                expect((await tokenRepo.findById(otp1.id))?.usadoEn).toEqual(
                    fechaInv
                );
                expect((await tokenRepo.findById(otp2.id))?.usadoEn).toEqual(
                    fechaInv
                );
                expect(
                    (await tokenRepo.findById(resetToken.id))?.usadoEn
                ).toBeNull();

                // Al borrar el usuario, PostgreSQL elimina todos sus tokens en cascada (ON DELETE CASCADE)
                expect(await usuarioRepo.delete(usuario.id)).toBe(true);
                expect(await tokenRepo.findById(otp1.id)).toBeNull();
                expect(await tokenRepo.findById(otp2.id)).toBeNull();
                expect(await tokenRepo.findById(resetToken.id)).toBeNull();
                expect(
                    await tokenRepo.findByUsuarioYTipo(usuario.id, 'OTP_LOGIN')
                ).toEqual([]);
            });

            it('incrementa intentos fallidos de forma atómica bajo peticiones concurrentes y bloquea al alcanzar el máximo', async () => {
                const usuario = await crearUsuarioTemporal('intentos-atomicos');
                const ahora = new Date();

                // 1. Incrementos atómicos concurrentes en el repositorio
                const { tokenId } = await otpServiceSingleton.generar(
                    usuario.id,
                    'LOGIN',
                    ahora
                );

                const resultadosIncremento = await Promise.all(
                    Array.from({ length: 5 }, () =>
                        tokenRepo.incrementarIntentos(tokenId)
                    )
                );
                expect(resultadosIncremento.every((r) => r !== null)).toBe(true);

                const trasIncrementos = await tokenRepo.findById(tokenId);
                expect(trasIncrementos?.intentos).toBe(5);
                expect(await tokenRepo.incrementarIntentos(999_999_999)).toBeNull();

                // 2. Verificaciones fallidas concurrentes vía OtpService en PostgreSQL
                const { codigo, tokenId: segundoTokenId } =
                    await otpServiceSingleton.generar(
                        usuario.id,
                        'LOGIN',
                        new Date(ahora.getTime() + 1000)
                    );
                const codigoIncorrecto =
                    codigo === '000000' ? '999999' : '000000';
                const tCheck = new Date(ahora.getTime() + 2000);

                const fallosConcurrentes = await Promise.all(
                    Array.from({ length: MAX_INTENTOS_OTP }, () =>
                        otpServiceSingleton.verificar(
                            usuario.id,
                            'LOGIN',
                            codigoIncorrecto,
                            tCheck
                        )
                    )
                );
                expect(fallosConcurrentes.every((r) => !r.valido)).toBe(true);

                const guardadoTrasFallos =
                    await tokenRepo.findById(segundoTokenId);
                expect(guardadoTrasFallos?.intentos).toBe(MAX_INTENTOS_OTP);

                // Incluso con el código correcto, queda rechazado por INTENTOS_AGOTADOS
                const intentoPosterior = await otpServiceSingleton.verificar(
                    usuario.id,
                    'LOGIN',
                    codigo,
                    tCheck
                );
                expect(intentoPosterior).toMatchObject({
                    valido: false,
                    motivo: 'INTENTOS_AGOTADOS',
                    intentosRestantes: 0,
                });
            });

            it('garantiza uso único de OTP bajo peticiones concurrentes (repositorio, OtpService y HTTP)', async () => {
                const usuario = await crearUsuarioTemporal(
                    'otp-unico',
                    'ClaveOtpUnico1!'
                );
                const ahora = new Date();

                // 1. Nivel repositorio: 3 llamadas concurrentes a marcarUsado -> exactamente 1 gana
                const { tokenId: tokenRepoId } =
                    await otpServiceSingleton.generar(
                        usuario.id,
                        'REGISTRO',
                        ahora
                    );
                const marcados = await Promise.all([
                    tokenRepo.marcarUsado(tokenRepoId, ahora),
                    tokenRepo.marcarUsado(tokenRepoId, ahora),
                    tokenRepo.marcarUsado(tokenRepoId, ahora),
                ]);
                expect(marcados.filter((m) => m !== null)).toHaveLength(1);
                expect(marcados.filter((m) => m === null)).toHaveLength(2);

                // 2. Nivel servicio: 3 verificaciones concurrentes con el mismo código válido -> 1 válida, 2 YA_USADO
                const { codigo, tokenId } = await otpServiceSingleton.generar(
                    usuario.id,
                    'LOGIN',
                    new Date(ahora.getTime() + 1000)
                );
                const tVerif = new Date(ahora.getTime() + 2000);
                const resultadosVerif = await Promise.all([
                    otpServiceSingleton.verificar(
                        usuario.id,
                        'LOGIN',
                        codigo,
                        tVerif
                    ),
                    otpServiceSingleton.verificar(
                        usuario.id,
                        'LOGIN',
                        codigo,
                        tVerif
                    ),
                    otpServiceSingleton.verificar(
                        usuario.id,
                        'LOGIN',
                        codigo,
                        tVerif
                    ),
                ]);

                const exitosos = resultadosVerif.filter((r) => r.valido);
                const rechazados = resultadosVerif.filter((r) => !r.valido);
                expect(exitosos).toHaveLength(1);
                expect(rechazados).toHaveLength(2);
                for (const rechazo of rechazados) {
                    if (!rechazo.valido) {
                        expect(rechazo.motivo).toBe('YA_USADO');
                    }
                }
                expect((await tokenRepo.findById(tokenId))?.usadoEn).not.toBeNull();

                // 3. Nivel HTTP: login + 2 peticiones concurrentes a /auth/verificar-otp -> exactamente 1 da 200 y 1 da 401
                let codigoHttp = '';
                const spyCorreo = vi
                    .spyOn(emailServiceSingleton, 'enviarCodigoOtp')
                    .mockImplementationOnce(async (datos) => {
                        codigoHttp = datos.codigo;
                        return {
                            para: datos.destinatario,
                            asunto: 'OTP',
                            cuerpoTexto: datos.codigo,
                            cuerpoHtml: datos.codigo,
                            passwordTemporal: '',
                            tipo: 'OTP_LOGIN',
                            codigoOtp: datos.codigo,
                            enviadoEn: new Date().toISOString(),
                            modo: 'simulado',
                        };
                    });

                try {
                    await request(app)
                        .post('/api/v1/auth/login')
                        .send({
                            email: usuario.email,
                            password: 'ClaveOtpUnico1!',
                        })
                        .expect(200);
                } finally {
                    spyCorreo.mockRestore();
                }

                const [resHttp1, resHttp2] = await Promise.all([
                    request(app).post('/api/v1/auth/verificar-otp').send({
                        email: usuario.email,
                        codigo: codigoHttp,
                        proposito: 'LOGIN',
                    }),
                    request(app).post('/api/v1/auth/verificar-otp').send({
                        email: usuario.email,
                        codigo: codigoHttp,
                        proposito: 'LOGIN',
                    }),
                ]);

                const codigosEstado = [resHttp1.status, resHttp2.status].sort(
                    (a, b) => a - b
                );
                expect(codigosEstado).toEqual([200, 401]);
            });

            it('garantiza uso único del link de recuperación de contraseña bajo peticiones concurrentes en PostgreSQL', async () => {
                const usuario = await crearUsuarioTemporal(
                    'reset-unico',
                    'ClaveOriginal1!'
                );

                let linkCapturado = '';
                const spyLink = vi
                    .spyOn(emailServiceSingleton, 'enviarLinkRecuperacion')
                    .mockImplementationOnce(async (datos) => {
                        linkCapturado = datos.linkReset;
                        return {
                            para: datos.destinatario,
                            asunto: 'Recuperación',
                            cuerpoTexto: datos.linkReset,
                            cuerpoHtml: datos.linkReset,
                            passwordTemporal: '',
                            tipo: 'RECUPERACION_PASSWORD',
                            linkRecuperacion: datos.linkReset,
                            enviadoEn: new Date().toISOString(),
                            modo: 'simulado',
                        };
                    });

                try {
                    await request(app)
                        .post('/api/v1/auth/recuperar-password')
                        .send({ email: usuario.email })
                        .expect(200);
                    expect(spyLink).toHaveBeenCalledTimes(1);
                } finally {
                    spyLink.mockRestore();
                }

                const tokenPlano = extraerTokenDeLink(linkCapturado);
                expect(tokenPlano).toMatch(/^[a-f0-9]{64}$/);

                const hashEsperado = createHash('sha256')
                    .update(tokenPlano)
                    .digest('hex');
                const tokenEnBd = await tokenRepo.findUltimoPorUsuarioYTipo(
                    usuario.id,
                    'RESET_PASSWORD'
                );
                expect(tokenEnBd).not.toBeNull();
                expect(tokenEnBd?.codigoHash).toBe(hashEsperado);
                expect(tokenEnBd?.usadoEn).toBeNull();

                // Dos peticiones concurrentes con el mismo token y contraseñas distintas
                const claveA = 'ClaveGanadoraA1!';
                const claveB = 'ClaveGanadoraB2!';
                const [resA, resB] = await Promise.all([
                    request(app)
                        .post('/api/v1/auth/restablecer-password')
                        .send({ token: tokenPlano, nuevaPassword: claveA }),
                    request(app)
                        .post('/api/v1/auth/restablecer-password')
                        .send({ token: tokenPlano, nuevaPassword: claveB }),
                ]);

                const estados = [resA.status, resB.status].sort(
                    (a, b) => a - b
                );
                expect(estados).toEqual([200, 400]);

                const tokenTrasReset = await tokenRepo.findById(tokenEnBd!.id);
                expect(tokenTrasReset?.usadoEn).not.toBeNull();

                const claveGanadora = resA.status === 200 ? claveA : claveB;
                const clavePerdedora = resA.status === 200 ? claveB : claveA;
                const usuarioActualizado = await usuarioRepo.findById(
                    usuario.id
                );
                expect(usuarioActualizado).toBeDefined();
                expect(
                    await compararPassword(
                        claveGanadora,
                        usuarioActualizado!.passwordHash
                    )
                ).toBe(true);
                expect(
                    await compararPassword(
                        clavePerdedora,
                        usuarioActualizado!.passwordHash
                    )
                ).toBe(false);
            });
        }
    );
});
