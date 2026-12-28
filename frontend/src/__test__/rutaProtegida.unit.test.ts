import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Route, Routes } from 'react-router-dom';
import { StaticRouter } from 'react-router-dom/server';
import { RutaProtegida } from '../../components/auth/RutaProtegida';
import { fetchAutenticado } from '../../services/api.service';
import {
    esTokenJwtVigente,
    evaluarAccesoRuta,
    guardarSesionUsuario,
    obtenerSesionValida,
    obtenerTokenActual,
    obtenerUsuarioActual,
    type IUsuarioSesion,
} from '../../services/sesion.service';

function crearJwtPrueba(payload: Record<string, unknown>): string {
    const headerBase64 = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
    const payloadBase64 = btoa(JSON.stringify(payload))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
    return `${headerBase64}.${payloadBase64}.firma_simulada`;
}

function crearWindowConStorage() {
    const mapa = new Map<string, string>();
    const dispatchEvent = vi.fn();
    const localStorage = {
        getItem: (clave: string) => mapa.get(clave) ?? null,
        setItem: (clave: string, valor: string) => {
            mapa.set(clave, valor);
        },
        removeItem: (clave: string) => {
            mapa.delete(clave);
        },
        clear: () => {
            mapa.clear();
        },
    };

    const windowMock = {
        localStorage,
        dispatchEvent,
        location: {
            pathname: '/usuarios',
            assign: vi.fn(),
        },
    };

    vi.stubGlobal('window', windowMock);
    return { mapa, localStorage, dispatchEvent, windowMock };
}

describe('Validación de sesión JWT, RutaProtegida y manejo compartido de 401', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    const usuarioAdmin: IUsuarioSesion = {
        id: 1,
        nombre: 'Bruna',
        email: 'bruna@example.com',
        rol: 'ADMIN',
    };

    const usuarioCliente: IUsuarioSesion = {
        id: 3,
        nombre: 'Berta',
        email: 'berta@example.com',
        rol: 'USUARIO',
    };

    describe('Validación de JWT (claim exp) y sesión', () => {
        it('esTokenJwtVigente valida estructura compacta y expiración según claim exp', () => {
            const ahoraMs = 1_700_000_000_000;
            const ahoraSeg = Math.floor(ahoraMs / 1000);

            const tokenVigente = crearJwtPrueba({
                sub: 1,
                rol: 'ADMIN',
                exp: ahoraSeg + 3600,
            });
            const tokenVencido = crearJwtPrueba({
                sub: 1,
                rol: 'ADMIN',
                exp: ahoraSeg - 10,
            });
            const tokenSinExp = crearJwtPrueba({
                sub: 1,
                rol: 'ADMIN',
            });

            expect(esTokenJwtVigente(tokenVigente, ahoraMs)).toBe(true);
            expect(esTokenJwtVigente(tokenVencido, ahoraMs)).toBe(false);
            expect(esTokenJwtVigente(tokenSinExp, ahoraMs)).toBe(false);
            expect(esTokenJwtVigente('no-es-un-jwt', ahoraMs)).toBe(false);
            expect(esTokenJwtVigente(null, ahoraMs)).toBe(false);
            expect(esTokenJwtVigente('', ahoraMs)).toBe(false);
        });

        it('obtenerSesionValida y evaluarAccesoRuta redirigen a /login si falta JWT o está vencido', () => {
            crearWindowConStorage();
            const ahoraMs = Date.now();

            // Sin sesión -> redirige a /login y marca limpiarSesion
            expect(obtenerSesionValida(ahoraMs)).toBeNull();
            expect(evaluarAccesoRuta(['ADMIN'], ahoraMs)).toEqual({
                permitido: false,
                redirigirA: '/login',
                limpiarSesion: true,
            });

            // Con JWT vencido -> redirige a /login y marca limpiarSesion
            const tokenVencido = crearJwtPrueba({
                sub: 1,
                rol: 'ADMIN',
                exp: Math.floor(ahoraMs / 1000) - 60,
            });
            guardarSesionUsuario(tokenVencido, usuarioAdmin);

            expect(obtenerSesionValida(ahoraMs)).toBeNull();
            expect(evaluarAccesoRuta(['ADMIN'], ahoraMs)).toEqual({
                permitido: false,
                redirigirA: '/login',
                limpiarSesion: true,
            });
        });

        it('evaluarAccesoRuta redirige a / sin limpiar sesión cuando el rol no está permitido', () => {
            crearWindowConStorage();
            const ahoraMs = Date.now();
            const tokenVigente = crearJwtPrueba({
                sub: 3,
                rol: 'USUARIO',
                exp: Math.floor(ahoraMs / 1000) + 3600,
            });
            guardarSesionUsuario(tokenVigente, usuarioCliente);

            const accesoAdmin = evaluarAccesoRuta(['ADMIN'], ahoraMs);
            expect(accesoAdmin).toEqual({
                permitido: false,
                redirigirA: '/',
                limpiarSesion: false,
            });
            // La sesión permanece guardada
            expect(obtenerTokenActual()).toBe(tokenVigente);
            expect(obtenerUsuarioActual()?.id).toBe(3);

            // Sin restricción de roles -> permitido para cualquier autenticado
            const accesoAutenticado = evaluarAccesoRuta(undefined, ahoraMs);
            expect(accesoAutenticado.permitido).toBe(true);
        });

        it('RutaProtegida renderiza el contenido solo cuando el JWT es vigente y el rol corresponde', () => {
            crearWindowConStorage();
            const tokenVigenteAdmin = crearJwtPrueba({
                sub: 1,
                rol: 'ADMIN',
                exp: Math.floor(Date.now() / 1000) + 3600,
            });
            const tokenVigenteCliente = crearJwtPrueba({
                sub: 3,
                rol: 'USUARIO',
                exp: Math.floor(Date.now() / 1000) + 3600,
            });

            const renderConOutlet = () =>
                renderToStaticMarkup(
                    createElement(
                        StaticRouter,
                        { location: '/usuarios' },
                        createElement(
                            Routes,
                            null,
                            createElement(
                                Route,
                                {
                                    element: createElement(RutaProtegida, {
                                        rolesPermitidos: ['ADMIN'],
                                    }),
                                },
                                createElement(Route, {
                                    path: '/usuarios',
                                    element: createElement(
                                        'div',
                                        null,
                                        'Panel de Usuarios'
                                    ),
                                })
                            )
                        )
                    )
                );

            // Sin sesión -> no renderiza el panel protegido
            expect(renderConOutlet()).not.toContain('Panel de Usuarios');

            // Con sesión USUARIO -> no renderiza el panel solo ADMIN
            guardarSesionUsuario(tokenVigenteCliente, usuarioCliente);
            expect(renderConOutlet()).not.toContain('Panel de Usuarios');

            // Con sesión ADMIN -> renderiza el panel protegido
            guardarSesionUsuario(tokenVigenteAdmin, usuarioAdmin);
            expect(renderConOutlet()).toContain('Panel de Usuarios');
        });
    });

    describe('Manejo compartido del 401 en fetchAutenticado', () => {
        it('limpia la sesión y redirige a /login ante 401 por sesión inválida o vencida con Bearer token', async () => {
            crearWindowConStorage();
            const token = crearJwtPrueba({
                sub: 1,
                rol: 'ADMIN',
                exp: Math.floor(Date.now() / 1000) + 3600,
            });
            guardarSesionUsuario(token, usuarioAdmin);

            const redirigirSpy = vi.fn();
            const fetchSpy = vi.fn().mockResolvedValue(
                new Response(
                    JSON.stringify({
                        codigo: 401,
                        msj: 'El token de sesión ha expirado. Iniciá sesión nuevamente',
                        datos: null,
                        code: 401,
                        msg: 'El token de sesión ha expirado. Iniciá sesión nuevamente',
                        data: null,
                    }),
                    { status: 401 }
                )
            );
            vi.stubGlobal('fetch', fetchSpy);

            const res = await fetchAutenticado(
                '/api/v1/usuarios',
                {
                    method: 'GET',
                    headers: { Authorization: `Bearer ${token}` },
                },
                redirigirSpy
            );

            expect(res.status).toBe(401);
            expect(obtenerTokenActual()).toBeNull();
            expect(obtenerUsuarioActual()).toBeNull();
            expect(redirigirSpy).toHaveBeenCalledTimes(1);
        });

        it('NO limpia sesión ni redirige ante 401 por contraseña actual incorrecta en PATCH /usuarios/:id/password', async () => {
            crearWindowConStorage();
            const token = crearJwtPrueba({
                sub: 3,
                rol: 'USUARIO',
                exp: Math.floor(Date.now() / 1000) + 3600,
            });
            guardarSesionUsuario(token, usuarioCliente);

            const redirigirSpy = vi.fn();
            const fetchSpy = vi.fn().mockResolvedValue(
                new Response(
                    JSON.stringify({
                        code: 401,
                        msg: 'La contraseña actual es incorrecta. Te quedan 2 intentos antes de que la cuenta se bloquee por 30 minutos.',
                        data: { intentosRestantes: 2 },
                    }),
                    { status: 401 }
                )
            );
            vi.stubGlobal('fetch', fetchSpy);

            const res = await fetchAutenticado(
                '/api/v1/usuarios/3/password',
                {
                    method: 'PATCH',
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${token}`,
                    },
                    body: JSON.stringify({}),
                },
                redirigirSpy
            );

            expect(res.status).toBe(401);
            const body = (await res.json()) as {
                data: { intentosRestantes: number };
            };
            expect(body.data.intentosRestantes).toBe(2);
            expect(obtenerTokenActual()).toBe(token);
            expect(obtenerUsuarioActual()?.id).toBe(3);
            expect(redirigirSpy).not.toHaveBeenCalled();
        });

        it('NO limpia sesión ni redirige ante 401 en rutas públicas de auth (login/OTP) ni ante 403', async () => {
            crearWindowConStorage();
            const token = crearJwtPrueba({
                sub: 3,
                rol: 'USUARIO',
                exp: Math.floor(Date.now() / 1000) + 3600,
            });
            guardarSesionUsuario(token, usuarioCliente);

            const redirigirSpy = vi.fn();
            const fetchSpy = vi
                .fn()
                .mockResolvedValueOnce(
                    new Response(
                        JSON.stringify({
                            code: 401,
                            msg: 'Credenciales inválidas',
                            data: null,
                        }),
                        { status: 401 }
                    )
                )
                .mockResolvedValueOnce(
                    new Response(
                        JSON.stringify({
                            code: 401,
                            msg: 'Código de verificación inválido o expirado',
                            data: null,
                        }),
                        { status: 401 }
                    )
                )
                .mockResolvedValueOnce(
                    new Response(
                        JSON.stringify({
                            code: 403,
                            msg: 'Acceso denegado',
                            data: null,
                        }),
                        { status: 403 }
                    )
                );
            vi.stubGlobal('fetch', fetchSpy);

            await fetchAutenticado(
                '/api/v1/auth/login',
                {
                    method: 'POST',
                    headers: { Authorization: `Bearer ${token}` },
                },
                redirigirSpy
            );

            await fetchAutenticado(
                '/api/v1/auth/verificar-otp',
                {
                    method: 'POST',
                    headers: { Authorization: `Bearer ${token}` },
                },
                redirigirSpy
            );

            await fetchAutenticado(
                '/api/v1/usuarios',
                {
                    method: 'GET',
                    headers: { Authorization: `Bearer ${token}` },
                },
                redirigirSpy
            );

            expect(obtenerTokenActual()).toBe(token);
            expect(obtenerUsuarioActual()?.id).toBe(3);
            expect(redirigirSpy).not.toHaveBeenCalled();
        });
    });
});
