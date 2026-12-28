import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Servidor } from '../core/Servidor';
import {
    autenticarJWT,
    autorizarRoles,
} from '../middlewares/autorizacion.middleware';
import { emailServiceSingleton } from '../service/email.service';
import {
    ErrorAutenticacionJwt,
    extraerTokenBearer,
    JwtService,
    jwtServiceSingleton,
    tieneEstructuraJwtCompacto,
} from '../service/jwt.service';

describe('JwtService y Middlewares RBAC (autenticarJWT / autorizarRoles)', () => {
    const jwtTest = new JwtService('secreto_unitario_fixer_2026_seguro', '2h');

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('firma y verifica correctamente un JWT compacto conservando rol, prestadorId y debeCambiarPassword', () => {
        const token = jwtTest.firmarToken({
            id: 2,
            email: 'carlos@example.com',
            rol: 'PRESTADOR',
            prestadorId: 1,
            debeCambiarPassword: true,
        });

        expect(tieneEstructuraJwtCompacto(token)).toBe(true);

        const verificado = jwtTest.verificarToken(token);
        expect(verificado).toEqual({
            id: 2,
            email: 'carlos@example.com',
            rol: 'PRESTADOR',
            prestadorId: 1,
            debeCambiarPassword: true,
        });
    });

    it('rechaza tokens malformados, con firma adulterada o expirados con ErrorAutenticacionJwt (401)', () => {
        expect(() => jwtTest.verificarToken('no-es-un-jwt')).toThrowError(
            ErrorAutenticacionJwt
        );

        const tokenOtroSecreto = new JwtService('otro_secreto_distinto').firmarToken({
            id: 1,
            email: 'bruna@example.com',
            rol: 'ADMIN',
        });

        try {
            jwtTest.verificarToken(tokenOtroSecreto);
            expect.unreachable('Debió rechazar firma inválida');
        } catch (error) {
            expect(error).toBeInstanceOf(ErrorAutenticacionJwt);
            expect((error as ErrorAutenticacionJwt).statusCode).toBe(401);
            expect((error as ErrorAutenticacionJwt).motivo).toBe('TOKEN_INVALIDO');
        }

        const tokenExpirado = jwtTest.firmarToken(
            {
                id: 1,
                email: 'bruna@example.com',
                rol: 'ADMIN',
            },
            { expiresIn: -10 }
        );

        try {
            jwtTest.verificarToken(tokenExpirado);
            expect.unreachable('Debió rechazar token expirado');
        } catch (error) {
            expect(error).toBeInstanceOf(ErrorAutenticacionJwt);
            expect((error as ErrorAutenticacionJwt).statusCode).toBe(401);
            expect((error as ErrorAutenticacionJwt).motivo).toBe('TOKEN_EXPIRADO');
        }
    });

    it('extraerTokenBearer parsea el esquema Bearer y lanza TOKEN_MALFORMADO ante esquemas inválidos', () => {
        expect(extraerTokenBearer(undefined)).toBeNull();
        expect(extraerTokenBearer('   ')).toBeNull();
        expect(extraerTokenBearer('Bearer abc.def.ghi')).toBe('abc.def.ghi');
        expect(() => extraerTokenBearer('Basic dXNlcjpwYXNz')).toThrowError(
            ErrorAutenticacionJwt
        );
    });

    it('autenticarJWT y autorizarRoles bloquean accesos sin token (401) o sin rol permitido (403) y habilitan roles válidos (200)', async () => {
        const appRbac = express();
        appRbac.use(express.json());

        appRbac.get('/privado/perfil', autenticarJWT, (req, res) => {
            res.status(200).json({ usuario: req.usuario });
        });

        appRbac.get(
            '/privado/solo-admin',
            autenticarJWT,
            autorizarRoles('ADMIN'),
            (req, res) => {
                res.status(200).json({ ok: true, rol: req.usuario?.rol });
            }
        );

        // Sin header Authorization -> 401
        await request(appRbac).get('/privado/perfil').expect(401);

        // Header malformado -> 401
        await request(appRbac)
            .get('/privado/perfil')
            .set('Authorization', 'Token invalido')
            .expect(401);

        // Token válido de USUARIO -> accede a /privado/perfil (200) pero recibe 403 en /privado/solo-admin
        const tokenCliente = jwtServiceSingleton.firmarToken({
            id: 3,
            email: 'berta@example.com',
            rol: 'USUARIO',
        });

        const resPerfil = await request(appRbac)
            .get('/privado/perfil')
            .set('Authorization', `Bearer ${tokenCliente}`)
            .expect(200);
        expect(resPerfil.body.usuario).toMatchObject({
            id: 3,
            email: 'berta@example.com',
            rol: 'USUARIO',
        });

        await request(appRbac)
            .get('/privado/solo-admin')
            .set('Authorization', `Bearer ${tokenCliente}`)
            .expect(403);

        // Token válido de ADMIN -> accede a /privado/solo-admin (200)
        const tokenAdmin = jwtServiceSingleton.firmarToken({
            id: 1,
            email: 'bruna@example.com',
            rol: 'ADMIN',
        });

        const resAdmin = await request(appRbac)
            .get('/privado/solo-admin')
            .set('Authorization', `Bearer ${tokenAdmin}`)
            .expect(200);
        expect(resAdmin.body).toEqual({ ok: true, rol: 'ADMIN' });
    });

    it('POST /api/v1/auth/login + verificar-otp emite un JWT real verificable que gobierna el control de acceso por rol en la API', async () => {
        const app = new Servidor().obtenerApp();

        const iniciarSesionConOtp = async (email: string, password: string) => {
            let codigoCapturado = '';
            const spyCorreo = vi
                .spyOn(emailServiceSingleton, 'enviarCodigoOtp')
                .mockImplementationOnce(async (datos) => {
                    codigoCapturado = datos.codigo;
                    return {
                        para: datos.destinatario,
                        asunto: 'Código OTP',
                        cuerpoTexto: datos.codigo,
                        cuerpoHtml: datos.codigo,
                        passwordTemporal: '',
                        tipo: 'OTP_LOGIN',
                        codigoOtp: datos.codigo,
                        enviadoEn: new Date().toISOString(),
                        modo: 'simulado',
                    };
                });
            spyCorreo.mockClear();

            try {
                const pasoLogin = await request(app)
                    .post('/api/v1/auth/login')
                    .send({ email, password })
                    .expect(200);

                expect(pasoLogin.body.data).toEqual({
                    requiereOtp: true,
                    email,
                    proposito: 'LOGIN',
                });
                expect(spyCorreo).toHaveBeenCalledTimes(1);
                expect(codigoCapturado).toMatch(/^\d{6}$/);
            } finally {
                spyCorreo.mockRestore();
            }

            return request(app)
                .post('/api/v1/auth/verificar-otp')
                .send({ email, codigo: codigoCapturado, proposito: 'LOGIN' })
                .expect(200);
        };

        const loginAdmin = await iniciarSesionConOtp(
            'bruna@example.com',
            '123456'
        );

        const tokenAdmin: string = loginAdmin.body.data.token;
        expect(tieneEstructuraJwtCompacto(tokenAdmin)).toBe(true);
        expect(jwtServiceSingleton.verificarToken(tokenAdmin)).toMatchObject({
            id: 1,
            email: 'bruna@example.com',
            rol: 'ADMIN',
        });

        // Acceso a ruta protegida usando exclusivamente Authorization: Bearer <jwt> (sin cabeceras x-usuario-*)
        await request(app)
            .get('/api/v1/usuarios')
            .set('Authorization', `Bearer ${tokenAdmin}`)
            .expect(200);

        // Login como USUARIO -> su Bearer JWT recibe 403 en administración de usuarios y alta de prestadores
        const loginCliente = await iniciarSesionConOtp(
            'berta@example.com',
            '123456'
        );

        const tokenCliente: string = loginCliente.body.data.token;

        await request(app)
            .get('/api/v1/usuarios')
            .set('Authorization', `Bearer ${tokenCliente}`)
            .expect(403);

        await request(app)
            .post('/api/v1/prestadores')
            .set('Authorization', `Bearer ${tokenCliente}`)
            .send({ nombre: 'Intento', apellido: 'NoAdmin', categoriaId: 1 })
            .expect(403);

        // Un JWT adulterado en cualquier endpoint protegido es rechazado con 401
        const tokenAdulterado = `${tokenAdmin.slice(0, -4)}XXXX`;
        await request(app)
            .get('/api/v1/usuarios')
            .set('Authorization', `Bearer ${tokenAdulterado}`)
            .expect(401);
    });
});
