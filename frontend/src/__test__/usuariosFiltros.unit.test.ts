import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UsuariosPage } from '../../pages/UsuariosPage';
import {
    guardarSesionUsuario,
    type IUsuarioSesion,
} from '../../services/sesion.service';
import {
    construirQueryUsuarios,
    derivarEstadoUsuario,
    obtenerUsuariosPaginados,
} from '../../services/usuarios.service';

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
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        location: {
            pathname: '/usuarios',
            assign: vi.fn(),
        },
    };

    vi.stubGlobal('window', windowMock);
    return { mapa, localStorage, windowMock };
}

describe('Filtros y búsqueda de usuarios en Frontend (UsuariosPage y usuarios.service)', () => {
    const usuarioAdmin: IUsuarioSesion = {
        id: 1,
        nombre: 'Bruna',
        email: 'bruna@example.com',
        rol: 'ADMIN',
    };

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('construirQueryUsuarios omite filtros vacíos y combina search, rol, estado y paginación', () => {
        expect(
            construirQueryUsuarios({
                page: 1,
                limit: 5,
                search: '   ',
                rol: '',
                estado: '',
            })
        ).toBe('page=1&limit=5');

        expect(
            construirQueryUsuarios({
                page: 2,
                limit: 5,
                search: '  carlos  ',
                rol: 'PRESTADOR',
                estado: 'BLOQUEADO',
            })
        ).toBe('page=2&limit=5&search=carlos&rol=PRESTADOR&estado=BLOQUEADO');
    });

    it('derivarEstadoUsuario clasifica BLOQUEADO, VERIFICADO y SIN_VERIFICAR correctamente', () => {
        const ahoraMs = new Date('2026-12-29T15:00:00.000Z').getTime();
        const futuro = new Date(ahoraMs + 10 * 60 * 1000).toISOString();
        const pasado = new Date(ahoraMs - 10 * 60 * 1000).toISOString();

        expect(
            derivarEstadoUsuario(
                { emailVerificado: true, bloqueadoHasta: futuro },
                ahoraMs
            )
        ).toBe('BLOQUEADO');
        expect(
            derivarEstadoUsuario(
                { emailVerificado: true, bloqueadoHasta: pasado },
                ahoraMs
            )
        ).toBe('VERIFICADO');
        expect(
            derivarEstadoUsuario({ emailVerificado: false }, ahoraMs)
        ).toBe('SIN_VERIFICAR');
        expect(
            derivarEstadoUsuario(
                { estado: 'VERIFICADO', emailVerificado: false },
                ahoraMs
            )
        ).toBe('VERIFICADO');
    });

    it('obtenerUsuariosPaginados consulta el backend con Bearer token, filtros activos y AbortSignal', async () => {
        crearWindowConStorage();
        guardarSesionUsuario('jwt-admin-prueba', usuarioAdmin);

        const fetchSpy = vi.fn().mockResolvedValue(
            new Response(
                JSON.stringify({
                    code: 200,
                    msg: 'Ok',
                    data: [],
                    meta: { page: 1, limit: 5, total: 0, totalPages: 1 },
                }),
                { status: 200 }
            )
        );
        vi.stubGlobal('fetch', fetchSpy);

        const controller = new AbortController();
        const resultado = await obtenerUsuariosPaginados(
            {
                page: 1,
                limit: 5,
                search: 'bruna',
                rol: 'ADMIN',
                estado: 'VERIFICADO',
            },
            usuarioAdmin,
            controller.signal
        );

        expect(resultado.ok).toBe(true);
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        expect(fetchSpy).toHaveBeenCalledWith(
            '/api/v1/usuarios?page=1&limit=5&search=bruna&rol=ADMIN&estado=VERIFICADO',
            expect.objectContaining({
                method: 'GET',
                signal: controller.signal,
                headers: expect.objectContaining({
                    Authorization: 'Bearer jwt-admin-prueba',
                }),
            })
        );
    });

    it('UsuariosPage renderiza buscador, selectores de rol y estado y botón de exportación para ADMIN', () => {
        crearWindowConStorage();
        guardarSesionUsuario('jwt-admin-prueba', usuarioAdmin);

        const html = renderToStaticMarkup(
            createElement(
                StaticRouter,
                { location: '/usuarios' },
                createElement(UsuariosPage)
            )
        );

        expect(html).toContain('aria-label="Buscar usuarios"');
        expect(html).toContain('aria-label="Filtrar por rol"');
        expect(html).toContain('aria-label="Filtrar por estado"');
        expect(html).toContain('Todos los roles');
        expect(html).toContain('Todos los estados');
        expect(html).toContain('BLOQUEADO');
        expect(html).toContain('VERIFICADO');
        expect(html).toContain('SIN_VERIFICAR');
        expect(html).toContain('Exportar a Excel');
    });
});
