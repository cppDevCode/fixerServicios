import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Servidor } from '../core/Servidor';
import { emailServiceSingleton } from '../service/email.service';
import { jwtServiceSingleton } from '../service/jwt.service';

const app = new Servidor().obtenerApp();

describe('Autorización JWT estricta en /api/v1/usuarios', () => {
    const tokenAdmin = jwtServiceSingleton.firmarToken({
        id: 1,
        email: 'bruna@example.com',
        rol: 'ADMIN',
    });

    const tokenPrestador = jwtServiceSingleton.firmarToken({
        id: 2,
        email: 'carlos@example.com',
        rol: 'PRESTADOR',
        prestadorId: 1,
    });

    const tokenUsuario3 = jwtServiceSingleton.firmarToken({
        id: 3,
        email: 'berta@example.com',
        rol: 'USUARIO',
    });

    const tokenExpiradoAdmin = jwtServiceSingleton.firmarToken(
        {
            id: 1,
            email: 'bruna@example.com',
            rol: 'ADMIN',
        },
        { expiresIn: -10 }
    );

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('POST /api/v1/usuarios sigue público sin JWT', async () => {
        const emailNuevo = `publico.registro.${Date.now()}@example.com`;
        const spyCorreo = vi
            .spyOn(emailServiceSingleton, 'enviarCodigoOtp')
            .mockResolvedValueOnce({
                para: emailNuevo,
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
                    nombre: 'Público',
                    apellido: 'Registro',
                    email: emailNuevo,
                    password: 'claveValida123',
                    preguntaSecreta: '¿Mascota?',
                    respuestaSecreta: 'Pipo',
                    esPrestador: false,
                })
                .expect(201);
        } finally {
            spyCorreo.mockRestore();
        }
    });

    it('GET /api/v1/usuarios responde 401 sin token, con headers x-usuario-* o token vencido; 403 con otro rol; y 200 solo con ADMIN', async () => {
        await request(app).get('/api/v1/usuarios').expect(401);

        await request(app)
            .get('/api/v1/usuarios')
            .set('x-usuario-rol', 'ADMIN')
            .set('x-usuario-id', '1')
            .expect(401);

        await request(app)
            .get('/api/v1/usuarios')
            .set('Authorization', `Bearer ${tokenExpiradoAdmin}`)
            .expect(401);

        await request(app)
            .get('/api/v1/usuarios')
            .set('Authorization', `Bearer ${tokenUsuario3}`)
            .expect(403);

        await request(app)
            .get('/api/v1/usuarios')
            .set('Authorization', `Bearer ${tokenPrestador}`)
            .expect(403);

        const resAdmin = await request(app)
            .get('/api/v1/usuarios')
            .set('Authorization', `Bearer ${tokenAdmin}`)
            .expect(200);
        expect(Array.isArray(resAdmin.body.data)).toBe(true);
    });

    it('GET /api/v1/usuarios/:id responde 401 sin token, 403 a otro usuario y 200 al propio usuario o ADMIN', async () => {
        await request(app).get('/api/v1/usuarios/3').expect(401);

        await request(app)
            .get('/api/v1/usuarios/3')
            .set('x-usuario-rol', 'ADMIN')
            .set('x-usuario-id', '1')
            .expect(401);

        await request(app)
            .get('/api/v1/usuarios/4')
            .set('Authorization', `Bearer ${tokenUsuario3}`)
            .expect(403);

        const resPropio = await request(app)
            .get('/api/v1/usuarios/3')
            .set('Authorization', `Bearer ${tokenUsuario3}`)
            .expect(200);
        expect(resPropio.body.data.id).toBe(3);

        const resAdmin = await request(app)
            .get('/api/v1/usuarios/3')
            .set('Authorization', `Bearer ${tokenAdmin}`)
            .expect(200);
        expect(resAdmin.body.data.id).toBe(3);
    });

    it('PATCH /api/v1/usuarios/:id responde 401 sin token, 403 a otro usuario, 200 al propio usuario/ADMIN e ignora rol/prestadorId/bloqueo', async () => {
        await request(app)
            .patch('/api/v1/usuarios/3')
            .send({ nombre: 'SinToken' })
            .expect(401);

        await request(app)
            .patch('/api/v1/usuarios/4')
            .set('Authorization', `Bearer ${tokenUsuario3}`)
            .send({ nombre: 'Ajeno' })
            .expect(403);

        // Propio usuario actualiza perfil e intenta elevar privilegios -> rol y prestadorId no cambian
        const resPropio = await request(app)
            .patch('/api/v1/usuarios/3')
            .set('Authorization', `Bearer ${tokenUsuario3}`)
            .send({
                nombre: 'Berta',
                rol: 'ADMIN',
                prestadorId: 99,
                bloqueadoHasta: '2099-01-01T00:00:00.000Z',
                debeCambiarPassword: true,
            })
            .expect(200);

        expect(resPropio.body.data.rol).toBe('USUARIO');
        expect(resPropio.body.data.prestadorId).toBeUndefined();
        expect(resPropio.body.data.debeCambiarPassword).toBeUndefined();

        // ADMIN puede editar otro usuario
        await request(app)
            .patch('/api/v1/usuarios/3')
            .set('Authorization', `Bearer ${tokenAdmin}`)
            .send({ nombre: 'Berta' })
            .expect(200);
    });

    it('PATCH /api/v1/usuarios/:id/password responde 401 sin token, 403 a otro usuario e incluso a ADMIN, y permite solo al propio usuario', async () => {
        const emailPropio = `auth.pass.${Date.now()}@example.com`;
        const spyCorreo = vi
            .spyOn(emailServiceSingleton, 'enviarCodigoOtp')
            .mockResolvedValueOnce({
                para: emailPropio,
                asunto: 'OTP',
                cuerpoTexto: '123456',
                cuerpoHtml: '123456',
                passwordTemporal: '',
                tipo: 'OTP_REGISTRO',
                codigoOtp: '123456',
                enviadoEn: new Date().toISOString(),
                modo: 'simulado',
            });

        let userId: number;
        try {
            const reg = await request(app)
                .post('/api/v1/usuarios')
                .send({
                    nombre: 'Mateo',
                    apellido: 'Clave',
                    email: emailPropio,
                    password: 'claveInicial1',
                    preguntaSecreta: '¿Mascota?',
                    respuestaSecreta: 'Rocky',
                    esPrestador: false,
                })
                .expect(201);
            userId = reg.body.data.usuario.id;
        } finally {
            spyCorreo.mockRestore();
        }

        const tokenPropio = jwtServiceSingleton.firmarToken({
            id: userId,
            email: emailPropio,
            rol: 'USUARIO',
        });

        const bodyCambio = {
            passwordActual: 'claveInicial1',
            nuevaPassword: 'claveNueva2026!',
            confirmarPassword: 'claveNueva2026!',
        };

        // Sin token -> 401
        await request(app)
            .patch(`/api/v1/usuarios/${userId}/password`)
            .send(bodyCambio)
            .expect(401);

        // Solo headers x-usuario-* -> 401
        await request(app)
            .patch(`/api/v1/usuarios/${userId}/password`)
            .set('x-usuario-rol', 'USUARIO')
            .set('x-usuario-id', String(userId))
            .send(bodyCambio)
            .expect(401);

        // Otro usuario -> 403
        await request(app)
            .patch(`/api/v1/usuarios/${userId}/password`)
            .set('Authorization', `Bearer ${tokenUsuario3}`)
            .send(bodyCambio)
            .expect(403);

        // ADMIN intentando cambiar contraseña de otro usuario -> 403
        await request(app)
            .patch(`/api/v1/usuarios/${userId}/password`)
            .set('Authorization', `Bearer ${tokenAdmin}`)
            .send(bodyCambio)
            .expect(403);

        // Propio usuario -> 200
        await request(app)
            .patch(`/api/v1/usuarios/${userId}/password`)
            .set('Authorization', `Bearer ${tokenPropio}`)
            .send(bodyCambio)
            .expect(200);
    });
});
