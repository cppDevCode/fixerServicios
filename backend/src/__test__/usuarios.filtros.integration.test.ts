import net from 'node:net';
import request from 'supertest';
import {
    afterAll,
    afterEach,
    beforeAll,
    describe,
    expect,
    it,
} from 'vitest';
import { prisma } from '../config/database';
import {
    PrismaUsuarioRepository,
    UsuarioRepository,
} from '../repository/usuario.repository';
import { jwtServiceSingleton } from '../service/jwt.service';
import { hashearPassword } from '../service/password.service';
import {
    ErrorValidacionUsuario,
    UsuarioService,
} from '../service/usuario.service';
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

describe('GET /api/v1/usuarios — Búsqueda y filtros por rol y estado', () => {
    const app = crearApp();

    const tokenAdmin = jwtServiceSingleton.firmarToken({
        id: 1,
        email: 'bruna@example.com',
        rol: 'ADMIN',
    });

    const tokenUsuario = jwtServiceSingleton.firmarToken({
        id: 3,
        email: 'berta@example.com',
        rol: 'USUARIO',
    });

    describe('Validaciones HTTP, permisos y filtros en memoria', () => {
        it('mantiene el acceso exclusivo para ADMIN (401 sin token, 403 otro rol) y rechaza rol o estado inválido con 400', async () => {
            await request(app).get('/api/v1/usuarios').expect(401);

            await request(app)
                .get('/api/v1/usuarios?rol=ADMIN')
                .set('Authorization', `Bearer ${tokenUsuario}`)
                .expect(403);

            const resRolInvalido = await request(app)
                .get('/api/v1/usuarios?rol=SUPERADMIN')
                .set('Authorization', `Bearer ${tokenAdmin}`)
                .expect(400);
            expect(resRolInvalido.body).toMatchObject({
                code: 400,
                data: null,
            });

            const resEstadoInvalido = await request(app)
                .get('/api/v1/usuarios?estado=SUSPENDIDO')
                .set('Authorization', `Bearer ${tokenAdmin}`)
                .expect(400);
            expect(resEstadoInvalido.body).toMatchObject({
                code: 400,
                data: null,
            });

            await request(app)
                .get('/api/v1/usuarios?rol=ADMIN&rol=USUARIO')
                .set('Authorization', `Bearer ${tokenAdmin}`)
                .expect(400);
        });

        it('sin parámetros conserva paginación y formato; filtra por search (nombre, apellido, email) y rol combinables', async () => {
            const resSinFiltros = await request(app)
                .get('/api/v1/usuarios')
                .set('Authorization', `Bearer ${tokenAdmin}`)
                .expect(200);

            expect(resSinFiltros.body.code).toBe(200);
            expect(resSinFiltros.body.msg).toBe('Ok');
            expect(Array.isArray(resSinFiltros.body.data)).toBe(true);
            expect(resSinFiltros.body.meta).toMatchObject({
                page: 1,
                limit: 10,
            });

            // Search case-insensitive por nombre, apellido y email
            const resPorNombre = await request(app)
                .get('/api/v1/usuarios?search=BRUNA')
                .set('Authorization', `Bearer ${tokenAdmin}`)
                .expect(200);
            expect(
                resPorNombre.body.data.some(
                    (u: { email: string }) => u.email === 'bruna@example.com'
                )
            ).toBe(true);

            const resPorApellido = await request(app)
                .get('/api/v1/usuarios?search=ramírez')
                .set('Authorization', `Bearer ${tokenAdmin}`)
                .expect(200);
            expect(
                resPorApellido.body.data.every(
                    (u: { apellido: string }) =>
                        u.apellido.toLowerCase().includes('ramírez')
                )
            ).toBe(true);

            // Filtro por rol + search combinados
            const resCombinado = await request(app)
                .get('/api/v1/usuarios?rol=PRESTADOR&search=CARLOS@EXAMPLE')
                .set('Authorization', `Bearer ${tokenAdmin}`)
                .expect(200);
            expect(resCombinado.body.data).toHaveLength(1);
            expect(resCombinado.body.data[0]).toMatchObject({
                email: 'carlos@example.com',
                rol: 'PRESTADOR',
            });
        });

        it('deriva y filtra estado (BLOQUEADO, VERIFICADO, SIN_VERIFICAR) excluyendo bloqueados de VERIFICADO y SIN_VERIFICAR', async () => {
            const repo = new UsuarioRepository();
            const service = new UsuarioService(repo);
            const hash = await hashearPassword('ClaveFiltro1!');
            const ahora = new Date('2026-12-29T15:00:00.000Z');
            const futuro = new Date(ahora.getTime() + 20 * 60 * 1000).toISOString();
            const pasado = new Date(ahora.getTime() - 20 * 60 * 1000).toISOString();

            const verificado = await repo.create({
                nombre: 'FiltroMemVerif',
                apellido: 'Uno',
                email: 'filtromem.verif@example.com',
                passwordHash: hash,
                rol: 'USUARIO',
                emailVerificado: true,
            });
            const sinVerificar = await repo.create({
                nombre: 'FiltroMemPend',
                apellido: 'Dos',
                email: 'filtromem.pend@example.com',
                passwordHash: hash,
                rol: 'USUARIO',
                emailVerificado: false,
            });
            const bloqueadoVerif = await repo.create({
                nombre: 'FiltroMemBloq',
                apellido: 'Tres',
                email: 'filtromem.bloq@example.com',
                passwordHash: hash,
                rol: 'PRESTADOR',
                emailVerificado: true,
                bloqueadoHasta: futuro,
            });
            const bloqueoVencido = await repo.create({
                nombre: 'FiltroMemExpirado',
                apellido: 'Cuatro',
                email: 'filtromem.expirado@example.com',
                passwordHash: hash,
                rol: 'USUARIO',
                emailVerificado: true,
                bloqueadoHasta: pasado,
            });

            const soloBloqueados = await service.listarUsuarios(
                1,
                10,
                'filtromem',
                { estado: 'BLOQUEADO', ahora }
            );
            expect(soloBloqueados.items.map((u) => u.id)).toEqual([
                bloqueadoVerif.id,
            ]);
            expect(soloBloqueados.items[0].estado).toBe('BLOQUEADO');

            const soloVerificados = await service.listarUsuarios(
                1,
                10,
                'filtromem',
                { estado: 'VERIFICADO', ahora }
            );
            expect(soloVerificados.items.map((u) => u.id)).toEqual([
                verificado.id,
                bloqueoVencido.id,
            ]);
            expect(
                soloVerificados.items.every((u) => u.estado === 'VERIFICADO')
            ).toBe(true);

            const soloSinVerificar = await service.listarUsuarios(
                1,
                10,
                'filtromem',
                { estado: 'SIN_VERIFICAR', ahora }
            );
            expect(soloSinVerificar.items.map((u) => u.id)).toEqual([
                sinVerificar.id,
            ]);
            expect(soloSinVerificar.items[0].estado).toBe('SIN_VERIFICAR');

            // Combinación search + rol + estado + paginación
            const combinado = await service.listarUsuarios(1, 1, 'FILTROMEM', {
                rol: 'USUARIO',
                estado: 'VERIFICADO',
                ahora,
            });
            expect(combinado.meta).toEqual({
                page: 1,
                limit: 1,
                total: 2,
                totalPages: 2,
            });
            expect(combinado.items).toHaveLength(1);

            await expect(
                service.listarUsuarios(1, 10, '', { rol: 'INVALIDO' })
            ).rejects.toThrow(ErrorValidacionUsuario);
            await expect(
                service.listarUsuarios(1, 10, '', { estado: 'INVALIDO' })
            ).rejects.toThrow(ErrorValidacionUsuario);
        });
    });

    describe('Filtros SQL (ILIKE, rol y estado) en PostgreSQL (USE_POSTGRES=true)', async () => {
        const postgresDisponible = await verificarPuertoPostgresDisponible();

        describe.skipIf(!postgresDisponible)(
            'Consultas reales con Prisma en PostgreSQL',
            () => {
                const usuarioRepo = new PrismaUsuarioRepository();
                const valorPrevioUsePostgres = process.env.USE_POSTGRES;
                const usuariosCreadosIds: number[] = [];

                beforeAll(() => {
                    process.env.USE_POSTGRES = 'true';
                });

                afterEach(async () => {
                    while (usuariosCreadosIds.length > 0) {
                        const id = usuariosCreadosIds.pop();
                        if (id !== undefined) {
                            await prisma.usuario.deleteMany({ where: { id } });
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

                it('filtra por search (ILIKE), rol y estado combinados directamente en PostgreSQL con paginación y valida 400', async () => {
                    const prefijo = `FiltroPg${Date.now()}`;
                    const hash = await hashearPassword('ClavePgFiltro1!');
                    const futuro = new Date(
                        Date.now() + 25 * 60 * 1000
                    ).toISOString();
                    const pasado = new Date(
                        Date.now() - 25 * 60 * 1000
                    ).toISOString();

                    const adminVerif = await usuarioRepo.create({
                        nombre: `${prefijo}Ana`,
                        apellido: 'Alvarez',
                        email: `${prefijo.toLowerCase()}.ana@example.com`,
                        passwordHash: hash,
                        rol: 'ADMIN',
                        emailVerificado: true,
                    });
                    const clienteSinVerif = await usuarioRepo.create({
                        nombre: `${prefijo}Bruno`,
                        apellido: 'Benitez',
                        email: `${prefijo.toLowerCase()}.bruno@example.com`,
                        passwordHash: hash,
                        rol: 'USUARIO',
                        emailVerificado: false,
                    });
                    const clienteBloqueado = await usuarioRepo.create({
                        nombre: `${prefijo}Carla`,
                        apellido: 'Castro',
                        email: `${prefijo.toLowerCase()}.carla@example.com`,
                        passwordHash: hash,
                        rol: 'USUARIO',
                        emailVerificado: true,
                        bloqueadoHasta: futuro,
                    });
                    const clienteDesbloqueado = await usuarioRepo.create({
                        nombre: `${prefijo}Diego`,
                        apellido: 'Diaz',
                        email: `${prefijo.toLowerCase()}.diego@example.com`,
                        passwordHash: hash,
                        rol: 'USUARIO',
                        emailVerificado: true,
                        bloqueadoHasta: pasado,
                    });

                    usuariosCreadosIds.push(
                        adminVerif.id,
                        clienteSinVerif.id,
                        clienteBloqueado.id,
                        clienteDesbloqueado.id
                    );

                    // 1. Search case-insensitive (ILIKE) por nombre/apellido/email
                    const resSearch = await request(app)
                        .get('/api/v1/usuarios')
                        .query({ search: prefijo.toUpperCase(), limit: 10 })
                        .set('Authorization', `Bearer ${tokenAdmin}`)
                        .expect(200);
                    expect(resSearch.body.meta.total).toBe(4);

                    // 2. Estado BLOQUEADO -> solo clienteBloqueado
                    const resBloqueados = await request(app)
                        .get('/api/v1/usuarios')
                        .query({
                            search: prefijo.toLowerCase(),
                            estado: 'BLOQUEADO',
                        })
                        .set('Authorization', `Bearer ${tokenAdmin}`)
                        .expect(200);
                    expect(
                        resBloqueados.body.data.map((u: { id: number }) => u.id)
                    ).toEqual([clienteBloqueado.id]);

                    // 3. Estado VERIFICADO -> adminVerif y clienteDesbloqueado (excluye bloqueado activo)
                    const resVerificados = await request(app)
                        .get('/api/v1/usuarios')
                        .query({
                            search: prefijo.toLowerCase(),
                            estado: 'VERIFICADO',
                        })
                        .set('Authorization', `Bearer ${tokenAdmin}`)
                        .expect(200);
                    expect(
                        resVerificados.body.data.map((u: { id: number }) => u.id)
                    ).toEqual([adminVerif.id, clienteDesbloqueado.id]);

                    // 4. Combinación rol + estado + search + paginación
                    const resCombinado = await request(app)
                        .get('/api/v1/usuarios')
                        .query({
                            search: 'benitez',
                            rol: 'USUARIO',
                            estado: 'SIN_VERIFICAR',
                            page: 1,
                            limit: 5,
                        })
                        .set('Authorization', `Bearer ${tokenAdmin}`)
                        .expect(200);
                    expect(resCombinado.body.meta.total).toBe(1);
                    expect(resCombinado.body.data[0]).toMatchObject({
                        id: clienteSinVerif.id,
                        rol: 'USUARIO',
                        estado: 'SIN_VERIFICAR',
                    });

                    // 5. Rol / estado inválidos -> 400
                    await request(app)
                        .get('/api/v1/usuarios')
                        .query({ rol: 'NO_EXISTE' })
                        .set('Authorization', `Bearer ${tokenAdmin}`)
                        .expect(400);
                    await request(app)
                        .get('/api/v1/usuarios')
                        .query({ estado: 'NO_EXISTE' })
                        .set('Authorization', `Bearer ${tokenAdmin}`)
                        .expect(400);
                });
            }
        );
    });
});
