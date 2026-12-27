import net from 'node:net';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../config/database';
import { jwtServiceSingleton } from '../service/jwt.service';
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

describe('Filtros avanzados por Backend y RBAC JWT en Prestadores y Categorías', () => {
    const app = crearApp();

    it('filtra prestadores por matriculado, garantia y ratingMin directamente en el Backend', async () => {
        const soloMatriculados = await request(app)
            .get('/api/v1/prestadores')
            .query({ matriculado: 'true', limit: 50 })
            .expect(200);

        expect(soloMatriculados.body.datos.length).toBeGreaterThan(0);
        expect(
            soloMatriculados.body.datos.every(
                (p: { matricula?: string }) =>
                    typeof p.matricula === 'string' &&
                    p.matricula.trim() !== ''
            )
        ).toBe(true);

        const sinGarantia = await request(app)
            .get('/api/v1/prestadores')
            .query({ garantia: 'false', limit: 50 })
            .expect(200);

        expect(sinGarantia.body.datos.length).toBeGreaterThan(0);
        expect(
            sinGarantia.body.datos.every(
                (p: { ofreceGarantia: boolean }) => p.ofreceGarantia === false
            )
        ).toBe(true);

        const mejorCalificados = await request(app)
            .get('/api/v1/prestadores')
            .query({
                ratingMin: '4.0',
                sortBy: 'ratingPromedio',
                order: 'desc',
                limit: 50,
            })
            .expect(200);

        expect(mejorCalificados.body.datos.length).toBeGreaterThan(0);
        expect(
            mejorCalificados.body.datos.every(
                (p: { ratingPromedio?: number }) =>
                    (p.ratingPromedio ?? 0) >= 4.0
            )
        ).toBe(true);
    });

    it('protege las rutas de escritura de /api/v1/categorias exigiendo rol ADMIN cuando se autentica con Bearer JWT', async () => {
        const tokenUsuario = jwtServiceSingleton.firmarToken({
            id: 3,
            email: 'berta@example.com',
            rol: 'USUARIO',
        });
        const tokenPrestador = jwtServiceSingleton.firmarToken({
            id: 2,
            email: 'carlos@example.com',
            rol: 'PRESTADOR',
            prestadorId: 1,
        });
        const tokenAdmin = jwtServiceSingleton.firmarToken({
            id: 1,
            email: 'bruna@example.com',
            rol: 'ADMIN',
        });

        await request(app)
            .post('/api/v1/categorias')
            .set('Authorization', `Bearer ${tokenUsuario}`)
            .send({ nombre: 'Domótica' })
            .expect(403);

        await request(app)
            .delete('/api/v1/categorias/1')
            .set('Authorization', `Bearer ${tokenPrestador}`)
            .expect(403);

        await request(app)
            .post('/api/v1/categorias')
            .set('Authorization', 'Bearer token.adulterado.invalido')
            .send({ nombre: 'Domótica' })
            .expect(401);

        const creada = await request(app)
            .post('/api/v1/categorias')
            .set('Authorization', `Bearer ${tokenAdmin}`)
            .send({ nombre: 'Domótica Hogar' })
            .expect(201);

        await request(app)
            .delete(`/api/v1/categorias/${creada.body.datos.id}`)
            .set('Authorization', `Bearer ${tokenAdmin}`)
            .expect(200);
    });
});

describe('Persistencia Real en PostgreSQL 16 (Prisma) — Prestadores, Categorías y Ubicaciones', async () => {
    const postgresDisponible = await verificarPuertoPostgresDisponible();

    describe.skipIf(!postgresDisponible)(
        'Operaciones SQL reales contra PostgreSQL (USE_POSTGRES=true)',
        () => {
            const app = crearApp();
            const valorPrevioUsePostgres = process.env.USE_POSTGRES;

            beforeAll(() => {
                process.env.USE_POSTGRES = 'true';
            });

            afterAll(async () => {
                if (valorPrevioUsePostgres === undefined) {
                    delete process.env.USE_POSTGRES;
                } else {
                    process.env.USE_POSTGRES = valorPrevioUsePostgres;
                }
                await prisma.$disconnect();
            });

            it('consulta categorías y prestadores desde PostgreSQL aplicando JOINs, AVG(calificacion), búsqueda sin tildes y filtros', async () => {
                const resCat = await request(app)
                    .get('/api/v1/categorias')
                    .query({ search: 'plomeria' })
                    .expect(200);

                expect(resCat.body.datos).toEqual([
                    { id: 1, slug: 'plomeria', nombre: 'Plomería' },
                ]);

                const resSinTilde = await request(app)
                    .get('/api/v1/prestadores')
                    .query({ search: 'gomez' })
                    .expect(200);

                expect(resSinTilde.body.meta.total).toBeGreaterThanOrEqual(1);
                expect(resSinTilde.body.datos[0]).toMatchObject({
                    id: 1,
                    nombre: 'Carlos',
                    apellido: 'Gómez',
                    categoriaNombre: 'Plomería',
                    localidad: 'Córdoba Capital',
                });
                expect(typeof resSinTilde.body.datos[0].ratingPromedio).toBe(
                    'number'
                );

                const resCombinado = await request(app)
                    .get('/api/v1/prestadores')
                    .query({
                        rubro: 'Plomería',
                        matriculado: 'true',
                        garantia: 'true',
                        sortBy: 'aniosExperiencia',
                        order: 'desc',
                    })
                    .expect(200);

                expect(resCombinado.body.datos.length).toBeGreaterThanOrEqual(
                    4
                );
                expect(resCombinado.body.datos[0].nombre).toBe('Roberto');
            });

            it('ejecuta el ciclo CRUD completo en PostgreSQL respetando ON DELETE RESTRICT en categorías y limpieza transaccional', async () => {
                const tokenAdmin = jwtServiceSingleton.firmarToken({
                    id: 1,
                    email: 'bruna@example.com',
                    rol: 'ADMIN',
                });

                // ON DELETE RESTRICT sobre categoría con prestadores en PostgreSQL -> 409
                await request(app)
                    .delete('/api/v1/categorias/1')
                    .set('Authorization', `Bearer ${tokenAdmin}`)
                    .expect(409);

                // Crear categoría temporal en PostgreSQL
                const slugUnico = `energia-solar-${Date.now()}`;
                const catCreada = await request(app)
                    .post('/api/v1/categorias')
                    .set('Authorization', `Bearer ${tokenAdmin}`)
                    .send({
                        nombre: `Energía Solar ${Date.now()}`,
                        slug: slugUnico,
                    })
                    .expect(201);

                const categoriaId: number = catCreada.body.datos.id;

                // Crear prestador vinculado con cuenta y correo temporal en PostgreSQL
                const emailTemp = `solar.pg.${Date.now()}@example.com`;
                const prestCreado = await request(app)
                    .post('/api/v1/prestadores')
                    .set('Authorization', `Bearer ${tokenAdmin}`)
                    .send({
                        nombre: 'Hernán',
                        apellido: 'Paneles',
                        email: emailTemp,
                        categoriaId,
                        provincia: 'Córdoba',
                        localidad: 'Córdoba Capital',
                        codigoPostal: '5000',
                        radio: 10,
                        matricula: 'MAT-SOLAR-1',
                        aniosExperiencia: 9,
                        acercaDe: 'Instalación de termotanques solares',
                        ofreceGarantia: true,
                        telefono: {
                            codPais: '+54',
                            codArea: '351',
                            nroTelefono: '4998877',
                        },
                    })
                    .expect(201);

                const prestadorId: number = prestCreado.body.datos.id;
                expect(prestCreado.body.credenciales).toMatchObject({
                    email: emailTemp,
                    enviado: true,
                    debeCambiarPassword: true,
                });

                // Mientras tiene el prestador asociado, no permite eliminar la categoría (409)
                await request(app)
                    .delete(`/api/v1/categorias/${categoriaId}`)
                    .set('Authorization', `Bearer ${tokenAdmin}`)
                    .expect(409);

                // Actualizar en PostgreSQL
                const prestActualizado = await request(app)
                    .put(`/api/v1/prestadores/${prestadorId}`)
                    .set('Authorization', `Bearer ${tokenAdmin}`)
                    .send({ aniosExperiencia: 12 })
                    .expect(200);
                expect(prestActualizado.body.datos.aniosExperiencia).toBe(12);

                // Eliminar prestador en PostgreSQL (ON DELETE SET NULL sobre usuario) y limpiar usuario + categoría
                await request(app)
                    .delete(`/api/v1/prestadores/${prestadorId}`)
                    .set('Authorization', `Bearer ${tokenAdmin}`)
                    .expect(200);

                await prisma.usuario.delete({ where: { email: emailTemp } });

                await request(app)
                    .delete(`/api/v1/categorias/${categoriaId}`)
                    .set('Authorization', `Bearer ${tokenAdmin}`)
                    .expect(200);
            });
        }
    );
});
