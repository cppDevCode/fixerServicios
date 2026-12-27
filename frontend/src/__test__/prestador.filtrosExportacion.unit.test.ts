import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ICategoria, IPrestador } from '../../interfaces/prestador.interface';
import { exportarCatalogoFiltradoDesdeBackend } from '../../services/exportarCatalogo.service';
import {
    construirQueryPrestadores,
    obtenerPrestadores,
} from '../../services/prestador.service';

const prestadorDinamicoMock: IPrestador = {
    id: 25,
    nombre: 'Hernán',
    apellido: 'Soler',
    matricula: 'MAT-9025',
    aniosExperiencia: 11,
    acercaDe: 'Instalación de paneles fotovoltaicos',
    ofreceGarantia: true,
    categoriaId: 15,
    localidad: 'Córdoba Capital',
    provincia: 'Córdoba',
    telefono: {
        codPais: '+54',
        codArea: '351',
        nroTelefono: '4550099',
    },
    ratingPromedio: 4.9,
};

const categoriasDinamicas: ICategoria[] = [
    { id: 15, slug: 'energia-solar', nombre: 'Energía Solar' },
];

describe('Filtros por Backend y exportación filtrada con JWT en Prestadores', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('construirQueryPrestadores serializa matriculado, garantia y ratingMin hacia el Backend', () => {
        const query = construirQueryPrestadores({
            page: 1,
            limit: 6,
            rubro: 'Plomería',
            localidad: 'Córdoba Capital',
            matriculado: true,
            garantia: false,
            ratingMin: 4.8,
            search: 'urgencias',
        });

        const params = new URLSearchParams(query);
        expect(params.get('matriculado')).toBe('true');
        expect(params.get('garantia')).toBe('false');
        expect(params.get('ratingMin')).toBe('4.8');
        expect(params.get('search')).toBe('urgencias');
        expect(params.get('localidad')).toBe('Córdoba Capital');
    });

    it('propaga Authorization: Bearer <jwt> al consultar y exportar prestadores filtrados en .pdf y .xlsx', async () => {
        const storageData: Record<string, string> = {
            token: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOjF9.firma',
            usuario: JSON.stringify({
                id: 1,
                nombre: 'Bruna',
                email: 'bruna@example.com',
                rol: 'ADMIN',
            }),
        };

        vi.stubGlobal('window', {
            localStorage: {
                getItem: (k: string) => storageData[k] ?? null,
                setItem: (k: string, v: string) => {
                    storageData[k] = v;
                },
                removeItem: (k: string) => {
                    delete storageData[k];
                },
            },
            dispatchEvent: vi.fn(),
        });

        const fetchSpy = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({
                codigo: 200,
                msj: 'Prestadores obtenidos correctamente',
                datos: [prestadorDinamicoMock],
                meta: { pagina: 1, limit: 1000, total: 1, totalPages: 1 },
            }),
        });
        vi.stubGlobal('fetch', fetchSpy);

        await obtenerPrestadores({ matriculado: true });
        expect(fetchSpy).toHaveBeenCalledWith(
            '/api/v1/prestadores?matriculado=true',
            {
                headers: expect.objectContaining({
                    Authorization:
                        'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOjF9.firma',
                    'x-usuario-rol': 'ADMIN',
                }),
            }
        );

        const pdfExportado = await exportarCatalogoFiltradoDesdeBackend(
            {
                search: 'Soler',
                matriculado: true,
                garantia: true,
            },
            'pdf',
            categoriasDinamicas
        );

        expect(pdfExportado.nombreArchivo).toBe('catalogo-prestadores.pdf');
        expect(pdfExportado.totalRegistros).toBe(1);
        expect(String(pdfExportado.contenido)).toContain('Energia Solar');

        const xlsxExportado = await exportarCatalogoFiltradoDesdeBackend(
            {
                search: 'Soler',
                matriculado: true,
            },
            'xlsx',
            categoriasDinamicas
        );

        expect(xlsxExportado.nombreArchivo).toBe('catalogo-prestadores.xlsx');
        expect(xlsxExportado.totalRegistros).toBe(1);
        expect(xlsxExportado.contenido).toBeInstanceOf(Uint8Array);
    });
});
