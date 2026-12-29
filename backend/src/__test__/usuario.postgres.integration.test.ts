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
import { PrismaPrestadorRepository } from '../repository/prestador.repository';
import { PrismaUsuarioRepository } from '../repository/usuario.repository';
import { emailServiceSingleton } from '../service/email.service';
import { jwtServiceSingleton } from '../service/jwt.service';
import {
    compararPassword,
    hashearPassword,
} from '../service/password.service';
import { PrestadorService } from '../service/prestador.service';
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

describe('Persistencia Real en PostgreSQL (Prisma) — Usuarios y Alta Atómica de Prestadores', async () => {
    const postgresDisponible = await verificarPuertoPostgresDisponible();

    describe.skipIf(!postgresDisponible)(
        'Operaciones SQL reales contra PostgreSQL (USE_POSTGRES=true)',
        () => {
            const app = crearApp();
            const usuarioRepo = new PrismaUsuarioRepository();
            const prestadorRepo = new PrismaPrestadorRepository();
            const valorPrevioUsePostgres = process.env.USE_POSTGRES;

            const usuariosCreadosIds: number[] = [];
            const prestadoresCreadosIds: number[] = [];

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

                while (prestadoresCreadosIds.length > 0) {
                    const prestadorId = prestadoresCreadosIds.pop();
                    if (prestadorId !== undefined) {
                        await prisma.prestador.deleteMany({
                            where: { id: prestadorId },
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

            it('persiste, consulta, actualiza y elimina todos los campos de usuario en PostgreSQL', async () => {
                const emailPrueba = `usuario.pg.${Date.now()}@example.com`;
                const passwordPlana = 'ClavePostgres!2026';
                const passwordHash = await hashearPassword(passwordPlana);
                const ahoraMs = Date.now();
                const bloqueadoHasta = new Date(
                    ahoraMs + 25 * 60 * 1000
                ).toISOString();

                const creado = await usuarioRepo.create({
                    nombre: 'Martina',
                    apellido: 'Postgres',
                    email: emailPrueba,
                    passwordHash,
                    rol: 'USUARIO',
                    emailVerificado: false,
                    ubicacionId: 1,
                    telefono: {
                        codPais: '+54',
                        codArea: '351',
                        nroTelefono: '4556677',
                    },
                    fechaNacimiento: '1994-05-12',
                    preguntaSecreta: '¿Nombre de tu primera mascota?',
                    respuestaSecretaHash: 'Simón',
                    intentosFallidosPassword: 2,
                    bloqueadoHasta,
                    debeCambiarPassword: true,
                });
                usuariosCreadosIds.push(creado.id);

                expect(creado.id).toBeGreaterThan(0);
                expect(await usuarioRepo.existsById(creado.id)).toBe(true);

                const porId = await usuarioRepo.findById(creado.id);
                expect(porId).toBeDefined();
                expect(porId).toMatchObject({
                    id: creado.id,
                    nombre: 'Martina',
                    apellido: 'Postgres',
                    email: emailPrueba,
                    passwordHash,
                    rol: 'USUARIO',
                    emailVerificado: false,
                    ubicacionId: 1,
                    telefono: {
                        codPais: '+54',
                        codArea: '351',
                        nroTelefono: '4556677',
                    },
                    fechaNacimiento: '1994-05-12',
                    preguntaSecreta: '¿Nombre de tu primera mascota?',
                    respuestaSecretaHash: 'Simón',
                    intentosFallidosPassword: 2,
                    bloqueadoHasta,
                    debeCambiarPassword: true,
                });
                expect(
                    await compararPassword(passwordPlana, porId!.passwordHash)
                ).toBe(true);

                // Búsqueda por email insensible a mayúsculas y espacios
                const porEmail = await usuarioRepo.findByEmail(
                    `  ${emailPrueba.toUpperCase()}  `
                );
                expect(porEmail?.id).toBe(creado.id);

                // Consultas de bloqueo activo y cambio obligatorio de contraseña
                const bloqueoActivo = await usuarioRepo.obtenerBloqueoActivo(
                    creado.id,
                    undefined,
                    ahoraMs + 60_000
                );
                expect(bloqueoActivo).toEqual({
                    bloqueadoHasta,
                    minutosRestantes: 24,
                });
                expect(
                    await usuarioRepo.obtenerBloqueoActivo(
                        creado.id,
                        undefined,
                        ahoraMs + 30 * 60 * 1000
                    )
                ).toBeNull();
                expect(
                    await usuarioRepo.requiereCambioPassword(creado.id)
                ).toBe(true);

                // Actualizar campos y limpiar bloqueadoHasta (undefined -> NULL en PostgreSQL)
                const actualizado = await usuarioRepo.update(creado.id, {
                    nombre: 'Martina Editada',
                    emailVerificado: true,
                    intentosFallidosPassword: 0,
                    bloqueadoHasta: undefined,
                    debeCambiarPassword: false,
                });
                expect(actualizado).toMatchObject({
                    id: creado.id,
                    nombre: 'Martina Editada',
                    emailVerificado: true,
                    intentosFallidosPassword: 0,
                    debeCambiarPassword: false,
                });
                expect(actualizado?.bloqueadoHasta).toBeUndefined();

                const trasUpdate = await usuarioRepo.findById(creado.id);
                expect(trasUpdate?.bloqueadoHasta).toBeUndefined();
                expect(trasUpdate?.emailVerificado).toBe(true);
                expect(
                    await usuarioRepo.obtenerBloqueoActivo(creado.id)
                ).toBeNull();
                expect(
                    await usuarioRepo.requiereCambioPassword(creado.id)
                ).toBe(false);

                // Listado incluye al usuario creado
                const todos = await usuarioRepo.findAll();
                expect(todos.some((u) => u.id === creado.id)).toBe(true);

                // Eliminación
                expect(await usuarioRepo.delete(creado.id)).toBe(true);
                expect(await usuarioRepo.delete(creado.id)).toBe(false);
                expect(await usuarioRepo.existsById(creado.id)).toBe(false);
            });

            it('vincula prestadorId, consulta bloqueo/cambio por prestadorId y desvincula al prestador en PostgreSQL', async () => {
                const prestador = await prestadorRepo.create({
                    nombre: 'Esteban',
                    apellido: 'Vinculo',
                    aniosExperiencia: 4,
                    acercaDe: 'Prueba vínculo usuario-prestador',
                    ofreceGarantia: true,
                    categoriaId: 1,
                    ubicacionId: 1,
                    telefono: {
                        codPais: '+54',
                        codArea: '11',
                        nroTelefono: '40009876',
                    },
                });
                prestadoresCreadosIds.push(prestador.id);

                const emailPrest = `prestador.vinculo.${Date.now()}@example.com`;
                const bloqueadoHasta = new Date(
                    Date.now() + 15 * 60 * 1000
                ).toISOString();
                const usuario = await usuarioRepo.create({
                    nombre: 'Esteban',
                    apellido: 'Vinculo',
                    email: emailPrest,
                    passwordHash: await hashearPassword('ClavePrest!2026'),
                    rol: 'PRESTADOR',
                    prestadorId: prestador.id,
                    emailVerificado: true,
                    bloqueadoHasta,
                    debeCambiarPassword: true,
                });
                usuariosCreadosIds.push(usuario.id);

                expect(
                    await usuarioRepo.requiereCambioPassword(
                        undefined,
                        prestador.id
                    )
                ).toBe(true);
                const bloqueoPorPrestador =
                    await usuarioRepo.obtenerBloqueoActivo(
                        undefined,
                        prestador.id
                    );
                expect(bloqueoPorPrestador?.bloqueadoHasta).toBe(bloqueadoHasta);

                await usuarioRepo.desvincularPrestador(prestador.id);
                const desvinculado = await usuarioRepo.findById(usuario.id);
                expect(desvinculado?.prestadorId).toBeUndefined();
            });

            it('garantiza atomicidad en alta de prestador y usuario en PostgreSQL (registro público y alta desde ADMIN)', async () => {
                const sufijo = Date.now();
                const emailRegistro = `atomico.reg.${sufijo}@example.com`;

                // 1. Registro público exitoso de PRESTADOR -> crea ambos registros vinculados con password hasheada
                const spyOtp = vi
                    .spyOn(emailServiceSingleton, 'enviarCodigoOtp')
                    .mockResolvedValueOnce({
                        para: emailRegistro,
                        asunto: 'OTP',
                        cuerpoTexto: '123456',
                        cuerpoHtml: '123456',
                        passwordTemporal: '',
                        tipo: 'OTP_REGISTRO',
                        codigoOtp: '123456',
                        enviadoEn: new Date().toISOString(),
                        modo: 'simulado',
                    });

                let resRegistro;
                try {
                    resRegistro = await request(app)
                        .post('/api/v1/usuarios')
                        .send({
                            nombre: 'Julián',
                            apellido: 'Atómico',
                            email: emailRegistro,
                            password: 'PasswordAtomica1!',
                            preguntaSecreta: '¿Mascota?',
                            respuestaSecreta: 'Rocco',
                            esPrestador: true,
                            especialidad: 'Plomería',
                        })
                        .expect(201);
                } finally {
                    spyOtp.mockRestore();
                }

                const usuarioRegId: number = resRegistro.body.data.usuario.id;
                const prestadorRegId: number =
                    resRegistro.body.data.prestador.id;
                usuariosCreadosIds.push(usuarioRegId);
                prestadoresCreadosIds.push(prestadorRegId);

                const usuarioGuardado = await usuarioRepo.findById(usuarioRegId);
                const prestadorGuardado =
                    await prestadorRepo.findById(prestadorRegId);
                expect(usuarioGuardado).toBeDefined();
                expect(prestadorGuardado).toBeDefined();
                expect(usuarioGuardado?.prestadorId).toBe(prestadorRegId);
                expect(usuarioGuardado?.emailVerificado).toBe(false);
                expect(usuarioGuardado?.passwordHash).not.toBe(
                    'PasswordAtomica1!'
                );
                expect(
                    await compararPassword(
                        'PasswordAtomica1!',
                        usuarioGuardado!.passwordHash
                    )
                ).toBe(true);

                // 2. Si falla el alta del prestador (categoría inexistente), NO se crea usuario huérfano
                const emailCatInvalida = `atomico.sincat.${sufijo}@example.com`;
                await request(app)
                    .post('/api/v1/usuarios')
                    .send({
                        nombre: 'Sin',
                        apellido: 'Categoria',
                        email: emailCatInvalida,
                        password: 'PasswordAtomica1!',
                        preguntaSecreta: '¿Mascota?',
                        respuestaSecreta: 'Luna',
                        esPrestador: true,
                        especialidad: 'EspecialidadInexistenteXYZ',
                    })
                    .expect(400);
                expect(
                    await usuarioRepo.findByEmail(emailCatInvalida)
                ).toBeUndefined();

                // 3. Si falla el alta del usuario dentro de la transacción (email duplicado), NO queda prestador huérfano
                const matriculaRollback = `MAT-ROLLBACK-${sufijo}`;
                const prestadorService = new PrestadorService();
                await expect(
                    prestadorService.crearConUsuarioEnBd(
                        {
                            nombre: 'Rollback',
                            apellido: 'Transaccion',
                            matricula: matriculaRollback,
                            aniosExperiencia: 3,
                            acercaDe: 'Debe revertirse',
                            ofreceGarantia: false,
                            categoriaId: 1,
                            ubicacionId: 1,
                            telefono: {
                                codPais: '+54',
                                codArea: '11',
                                nroTelefono: '40001111',
                            },
                        },
                        {
                            email: emailRegistro,
                            passwordHash: await hashearPassword('OtraClave123'),
                        }
                    )
                ).rejects.toThrow();

                const prestadorHuerfano = await prisma.prestador.findFirst({
                    where: { matricula: matriculaRollback },
                });
                expect(prestadorHuerfano).toBeNull();

                // 4. Alta desde ADMIN (POST /api/v1/prestadores) hashea la clave temporal y es atómica
                const tokenAdmin = jwtServiceSingleton.firmarToken({
                    id: 1,
                    email: 'bruna@example.com',
                    rol: 'ADMIN',
                });
                const emailAdminAlta = `atomico.admin.${sufijo}@example.com`;
                let passwordTemporalCapturada = '';
                const spyCredenciales = vi
                    .spyOn(emailServiceSingleton, 'enviarCredencialesTemporales')
                    .mockImplementationOnce(async (datos) => {
                        passwordTemporalCapturada = datos.passwordTemporal;
                        return {
                            para: datos.destinatario,
                            asunto: 'Credenciales',
                            cuerpoTexto: datos.passwordTemporal,
                            cuerpoHtml: datos.passwordTemporal,
                            passwordTemporal: datos.passwordTemporal,
                            tipo: 'CREDENCIALES',
                            enviadoEn: new Date().toISOString(),
                            modo: 'simulado',
                        };
                    });

                let resAltaAdmin;
                try {
                    resAltaAdmin = await request(app)
                        .post('/api/v1/prestadores')
                        .set('Authorization', `Bearer ${tokenAdmin}`)
                        .send({
                            nombre: 'Sofía',
                            apellido: 'AdminAlta',
                            email: emailAdminAlta,
                            categoriaId: 1,
                            ubicacionId: 1,
                            aniosExperiencia: 6,
                            acercaDe: 'Alta desde ADMIN en PostgreSQL',
                            ofreceGarantia: true,
                            telefono: {
                                codPais: '+54',
                                codArea: '11',
                                nroTelefono: '40002222',
                            },
                        })
                        .expect(201);
                } finally {
                    spyCredenciales.mockRestore();
                }

                const prestAdminId: number = resAltaAdmin.body.datos.id;
                prestadoresCreadosIds.push(prestAdminId);
                const usuarioAdminAlta =
                    await usuarioRepo.findByEmail(emailAdminAlta);
                expect(usuarioAdminAlta).toBeDefined();
                if (usuarioAdminAlta) {
                    usuariosCreadosIds.push(usuarioAdminAlta.id);
                }
                expect(usuarioAdminAlta?.prestadorId).toBe(prestAdminId);
                expect(usuarioAdminAlta?.emailVerificado).toBe(true);
                expect(usuarioAdminAlta?.debeCambiarPassword).toBe(true);
                expect(usuarioAdminAlta?.passwordHash).not.toBe(
                    passwordTemporalCapturada
                );
                expect(
                    await compararPassword(
                        passwordTemporalCapturada,
                        usuarioAdminAlta!.passwordHash
                    )
                ).toBe(true);
            });

            it('verifica que los usuarios semilla ADMIN, PRESTADOR y USUARIO en PostgreSQL estén verificados y con contraseña hasheada', async () => {
                const admin = await usuarioRepo.findByEmail('bruna@example.com');
                const prestador =
                    await usuarioRepo.findByEmail('carlos@example.com');
                const cliente =
                    await usuarioRepo.findByEmail('berta@example.com');

                if (!admin || !prestador || !cliente) {
                    return;
                }

                expect(admin.rol).toBe('ADMIN');
                expect(prestador.rol).toBe('PRESTADOR');
                expect(prestador.prestadorId).toBe(1);
                expect(cliente.rol).toBe('USUARIO');

                for (const semilla of [admin, prestador, cliente]) {
                    expect(semilla.emailVerificado).toBe(true);
                    expect(semilla.passwordHash).not.toBe('123456');
                    expect(semilla.passwordHash).toMatch(/^\$2[aby]\$/);
                }
            });
        }
    );
});
