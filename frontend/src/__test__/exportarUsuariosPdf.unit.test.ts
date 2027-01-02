import { jsPDF } from 'jspdf';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IUsuario } from '../../interfaces/usuario.interface';
import { UsuariosPage } from '../../pages/UsuariosPage';
import {
    COLUMNAS_EXPORTACION_USUARIOS,
    exportarUsuariosPdfDesdeBackend,
    formatearFechaReporteUsuarios,
    formatearFiltrosAplicadosPdf,
    generarDocumentoPdfUsuarios,
    mapearFilaUsuarioExportacion,
    NOMBRE_ARCHIVO_PDF_USUARIOS,
    TITULO_PDF_USUARIOS,
} from '../../services/exportarUsuarios.service';
import {
    guardarSesionUsuario,
    type IUsuarioSesion,
} from '../../services/sesion.service';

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

describe('Exportación PDF del Padrón de Usuarios (jsPDF + jspdf-autotable)', () => {
    const usuarioAdmin: IUsuarioSesion = {
        id: 1,
        nombre: 'Bruna',
        email: 'bruna@example.com',
        rol: 'ADMIN',
    };

    const usuariosMuestra: IUsuario[] = [
        {
            id: 1,
            nombre: 'Bruna',
            apellido: 'Ramírez',
            email: 'bruna@example.com',
            rol: 'ADMIN',
            estado: 'VERIFICADO',
            emailVerificado: true,
            ubicacionId: 1,
            preguntaSecreta: '¿Nombre de tu primera mascota?',
        },
        {
            id: 2,
            nombre: 'Carlos',
            apellido: 'Gómez',
            email: 'carlos@example.com',
            rol: 'PRESTADOR',
            estado: 'BLOQUEADO',
            emailVerificado: true,
            bloqueadoHasta: '2099-01-01T00:00:00.000Z',
            ubicacionId: 2,
            preguntaSecreta: '¿Ciudad de nacimiento?',
        },
        {
            id: 3,
            nombre: 'Berta',
            apellido: 'Martínez',
            email: 'berta@example.com',
            rol: 'USUARIO',
            estado: 'SIN_VERIFICAR',
            emailVerificado: false,
        },
    ];

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('formatea correctamente el resumen de filtros aplicados con y sin filtros', () => {
        expect(formatearFiltrosAplicadosPdf({})).toBe(
            'Sin filtros aplicados (todos los usuarios)'
        );

        expect(
            formatearFiltrosAplicadosPdf({
                search: '  carlos  ',
                rol: 'PRESTADOR',
                estado: 'BLOQUEADO',
            })
        ).toBe('Búsqueda: "carlos" | Rol: PRESTADOR | Estado: Bloqueado');
    });

    it('mapea exactamente las mismas columnas que el XLSX excluyendo contraseñas, hashes y preguntas secretas', () => {
        expect([...COLUMNAS_EXPORTACION_USUARIOS]).toEqual([
            'ID',
            'Nombre',
            'Apellido',
            'Email',
            'Rol',
            'Estado',
            'Ubicación ID',
        ]);

        const usuarioConCamposSensibles = {
            ...usuariosMuestra[0],
            passwordHash: '$2b$10$hashSecretoNoExportable',
            respuestaSecretaHash: 'RespuestaSecretaNoExportable',
        } as unknown as IUsuario;

        const fila = mapearFilaUsuarioExportacion(usuarioConCamposSensibles);
        expect(fila).toEqual([
            '1',
            'Bruna',
            'Ramírez',
            'bruna@example.com',
            'ADMIN',
            'Verificado',
            '1',
        ]);

        const filaTexto = fila.join(' ');
        expect(filaTexto).not.toContain('hashSecretoNoExportable');
        expect(filaTexto).not.toContain('RespuestaSecretaNoExportable');
        expect(filaTexto).not.toContain('primera mascota');

        // Sin ubicacionId usa '-'
        expect(mapearFilaUsuarioExportacion(usuariosMuestra[2])[6]).toBe('-');
    });

    it('generarDocumentoPdfUsuarios genera un PDF válido con título, fecha, filtros aplicados y tabla de usuarios sin datos sensibles', () => {
        const fechaFija = new Date('2027-01-02T13:15:00.000Z');
        const textosEscritos: string[] = [];
        const instanciaPdf = new jsPDF({ orientation: 'landscape' });
        const textOriginal = instanciaPdf.text.bind(instanciaPdf);

        vi.spyOn(instanciaPdf, 'text').mockImplementation(
            (text, x, y, options, transform) => {
                if (Array.isArray(text)) {
                    textosEscritos.push(...text.map(String));
                } else {
                    textosEscritos.push(String(text));
                }
                return textOriginal(text, x, y, options, transform);
            }
        );

        const usuarioConSensibles = {
            ...usuariosMuestra[0],
            passwordHash: '$2b$10$secretoProhibidoEnPdf',
            respuestaSecretaHash: 'FirulaisSecreto',
        } as unknown as IUsuario;

        const documento = generarDocumentoPdfUsuarios(
            [usuarioConSensibles, usuariosMuestra[1]],
            {
                filtros: {
                    search: 'bruna',
                    rol: 'ADMIN',
                    estado: 'VERIFICADO',
                },
                fecha: fechaFija,
                crearDocumento: () => instanciaPdf,
            }
        );

        const contenidoBinario = new Uint8Array(
            documento.output('arraybuffer')
        );
        const cabecera = new TextDecoder().decode(contenidoBinario.slice(0, 5));
        expect(cabecera).toBe('%PDF-');

        const todoElTexto = textosEscritos.join('\n');
        expect(todoElTexto).toContain(TITULO_PDF_USUARIOS);
        expect(todoElTexto).toContain(formatearFechaReporteUsuarios(fechaFija));
        expect(todoElTexto).toContain(
            'Filtros aplicados: Búsqueda: "bruna" | Rol: ADMIN | Estado: Verificado'
        );
        expect(todoElTexto).toContain('Total de usuarios exportados: 2');
        expect(todoElTexto).toContain('bruna@example.com');
        expect(todoElTexto).toContain('carlos@example.com');
        expect(todoElTexto).not.toContain('secretoProhibidoEnPdf');
        expect(todoElTexto).not.toContain('FirulaisSecreto');
        expect(todoElTexto).not.toContain('primera mascota');
    });

    it('exportarUsuariosPdfDesdeBackend consulta todos los registros filtrados con el token y descarga el PDF', async () => {
        crearWindowConStorage();
        guardarSesionUsuario('jwt-admin-pdf', usuarioAdmin);

        const guardarSpy = vi.fn();

        const fetchSpy = vi
            .fn()
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        code: 200,
                        msg: 'Ok',
                        data: [usuariosMuestra[0]],
                        meta: { page: 1, limit: 1000, total: 2, totalPages: 2 },
                    }),
                    { status: 200 }
                )
            )
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        code: 200,
                        msg: 'Ok',
                        data: [usuariosMuestra[0], usuariosMuestra[1]],
                        meta: { page: 1, limit: 2, total: 2, totalPages: 1 },
                    }),
                    { status: 200 }
                )
            );
        vi.stubGlobal('fetch', fetchSpy);

        const resultado = await exportarUsuariosPdfDesdeBackend(
            {
                search: 'example',
                rol: 'ADMIN',
                estado: 'VERIFICADO',
            },
            {
                usuarioActual: usuarioAdmin,
                totalEstimado: 5,
                guardarArchivo: guardarSpy,
            }
        );

        expect(fetchSpy).toHaveBeenCalledTimes(2);
        expect(fetchSpy).toHaveBeenNthCalledWith(
            1,
            '/api/v1/usuarios?page=1&limit=1000&search=example&rol=ADMIN&estado=VERIFICADO',
            expect.objectContaining({
                method: 'GET',
                headers: expect.objectContaining({
                    Authorization: 'Bearer jwt-admin-pdf',
                }),
            })
        );
        expect(fetchSpy).toHaveBeenNthCalledWith(
            2,
            '/api/v1/usuarios?page=1&limit=2&search=example&rol=ADMIN&estado=VERIFICADO',
            expect.objectContaining({
                method: 'GET',
                headers: expect.objectContaining({
                    Authorization: 'Bearer jwt-admin-pdf',
                }),
            })
        );

        expect(resultado.totalRegistros).toBe(2);
        expect(resultado.nombreArchivo).toBe(NOMBRE_ARCHIVO_PDF_USUARIOS);
        expect(guardarSpy).toHaveBeenCalledTimes(1);
        expect(guardarSpy).toHaveBeenCalledWith(
            resultado.documento,
            NOMBRE_ARCHIVO_PDF_USUARIOS
        );
    });

    it('no genera ni descarga el PDF y lanza aviso si no hay resultados o falla la consulta', async () => {
        crearWindowConStorage();
        guardarSesionUsuario('jwt-admin-pdf', usuarioAdmin);

        const guardarSpy = vi.fn();

        // Caso 1: sin resultados
        const fetchVacio = vi.fn().mockResolvedValue(
            new Response(
                JSON.stringify({
                    code: 200,
                    msg: 'Ok',
                    data: [],
                    meta: { page: 1, limit: 1000, total: 0, totalPages: 1 },
                }),
                { status: 200 }
            )
        );
        vi.stubGlobal('fetch', fetchVacio);

        await expect(
            exportarUsuariosPdfDesdeBackend(
                { search: 'inexistente' },
                { usuarioActual: usuarioAdmin, guardarArchivo: guardarSpy }
            )
        ).rejects.toThrow(
            'No hay usuarios que coincidan con los filtros aplicados para exportar.'
        );
        expect(guardarSpy).not.toHaveBeenCalled();

        // Caso 2: fallo del servidor
        const fetchError = vi.fn().mockResolvedValue(
            new Response(
                JSON.stringify({
                    code: 500,
                    msg: 'Error interno al consultar usuarios',
                    data: null,
                }),
                { status: 500 }
            )
        );
        vi.stubGlobal('fetch', fetchError);

        await expect(
            exportarUsuariosPdfDesdeBackend(
                {},
                { usuarioActual: usuarioAdmin, guardarArchivo: guardarSpy }
            )
        ).rejects.toThrow('Error interno al consultar usuarios');
        expect(guardarSpy).not.toHaveBeenCalled();
    });

    it('UsuariosPage muestra tanto el botón de exportar a Excel como el de exportar a PDF', () => {
        crearWindowConStorage();
        guardarSesionUsuario('jwt-admin-pdf', usuarioAdmin);

        const html = renderToStaticMarkup(
            createElement(
                StaticRouter,
                { location: '/usuarios' },
                createElement(UsuariosPage)
            )
        );

        expect(html).toContain('Exportar a Excel');
        expect(html).toContain('Exportar a PDF');
    });
});
