import type {
    IActualizarPrestador,
    ICategoria,
    ICrearPrestador,
    IFiltrosPrestador,
    IPrestador,
    RespuestaApi,
} from '../interfaces/prestador.interface';
import { fetchAutenticado } from './api.service';
import { construirHeadersAutenticacion } from './sesion.service';

export const API_BASE_URL = '/api/v1';

export const CATEGORIAS_POR_DEFECTO: ICategoria[] = [
    { id: 6, slug: 'albanileria', nombre: 'Albañilería' },
    { id: 5, slug: 'carpinteria', nombre: 'Carpintería' },
    { id: 8, slug: 'cerrajeria', nombre: 'Cerrajería' },
    { id: 2, slug: 'electricidad', nombre: 'Electricidad' },
    { id: 3, slug: 'gasista', nombre: 'Gasista' },
    { id: 7, slug: 'jardineria', nombre: 'Jardinería' },
    { id: 4, slug: 'pintura', nombre: 'Pintura' },
    { id: 1, slug: 'plomeria', nombre: 'Plomería' },
    { id: 9, slug: 'refrigeracion', nombre: 'Refrigeración' },
];

export function obtenerNombreCategoria(
    prestador: Pick<IPrestador, 'categoriaId' | 'categoriaNombre'>,
    categorias: ICategoria[] = CATEGORIAS_POR_DEFECTO
): string {
    if (prestador.categoriaNombre && prestador.categoriaNombre.trim() !== '') {
        return prestador.categoriaNombre;
    }
    const encontrada = categorias.find((c) => c.id === prestador.categoriaId);
    return encontrada?.nombre ?? String(prestador.categoriaId);
}

export const LOCALIDADES_POR_DEFECTO: string[] = [
    'CABA',
    'Córdoba Capital',
    'La Plata',
    'Mendoza',
    'Rosario',
];

export function construirQueryPrestadores(
    filtros: IFiltrosPrestador = {}
): string {
    const parametros = new URLSearchParams();

    if (filtros.page !== undefined) {
        parametros.set('page', String(filtros.page));
    }
    if (filtros.limit !== undefined) {
        parametros.set('limit', String(filtros.limit));
    }
    if (filtros.rubro && filtros.rubro.trim() !== '') {
        parametros.set('rubro', filtros.rubro.trim());
    }
    if (filtros.provincia && filtros.provincia.trim() !== '') {
        parametros.set('provincia', filtros.provincia.trim());
    }
    if (filtros.localidad && filtros.localidad.trim() !== '') {
        parametros.set('localidad', filtros.localidad.trim());
    }
    if (filtros.search && filtros.search.trim() !== '') {
        parametros.set('search', filtros.search.trim());
    }
    if (filtros.matriculado !== undefined) {
        parametros.set('matriculado', String(Boolean(filtros.matriculado)));
    }
    if (filtros.garantia !== undefined) {
        parametros.set('garantia', String(Boolean(filtros.garantia)));
    }
    if (
        filtros.ratingMin !== undefined &&
        Number.isFinite(filtros.ratingMin) &&
        filtros.ratingMin > 0
    ) {
        parametros.set('ratingMin', String(filtros.ratingMin));
    }
    if (filtros.sortBy) {
        parametros.set('sortBy', String(filtros.sortBy));
    }
    if (filtros.order) {
        parametros.set('order', filtros.order);
    }

    return parametros.toString();
}

async function fetchConAutenticacionOpcional(url: string): Promise<Response> {
    const headersAuth = construirHeadersAutenticacion();
    if (Object.keys(headersAuth).length > 0) {
        return fetch(url, { headers: headersAuth });
    }
    return fetch(url);
}

export async function obtenerPrestadores(
    filtros: IFiltrosPrestador = {},
    baseUrl: string = API_BASE_URL
): Promise<RespuestaApi<IPrestador[]>> {
    const query = construirQueryPrestadores(filtros);
    const url = query
        ? `${baseUrl}/prestadores?${query}`
        : `${baseUrl}/prestadores`;

    const respuesta = await fetchConAutenticacionOpcional(url);
    const resultado = (await respuesta.json()) as RespuestaApi<IPrestador[]>;

    if (!respuesta.ok) {
        throw new Error(
            resultado.msj || 'No se pudieron cargar los prestadores'
        );
    }

    return resultado;
}

export async function obtenerPrestadorPorId(
    id: number,
    baseUrl: string = API_BASE_URL
): Promise<RespuestaApi<IPrestador>> {
    const respuesta = await fetchConAutenticacionOpcional(
        `${baseUrl}/prestadores/${id}`
    );
    const resultado = (await respuesta.json()) as RespuestaApi<IPrestador>;

    if (!respuesta.ok) {
        throw new Error(
            resultado.msj || `No se encontró el prestador con ID ${id}`
        );
    }

    return resultado;
}

export async function crearPrestador(
    datos: ICrearPrestador,
    baseUrl: string = API_BASE_URL
): Promise<RespuestaApi<IPrestador>> {
    const respuesta = await fetchAutenticado(`${baseUrl}/prestadores`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...construirHeadersAutenticacion(),
        },
        body: JSON.stringify(datos),
    });

    const resultado = (await respuesta.json()) as RespuestaApi<IPrestador>;

    if (!respuesta.ok) {
        throw new Error(resultado.msj || 'No se pudo crear el prestador');
    }

    return resultado;
}

export async function actualizarPrestador(
    id: number,
    datos: IActualizarPrestador,
    baseUrl: string = API_BASE_URL
): Promise<RespuestaApi<IPrestador>> {
    const respuesta = await fetchAutenticado(`${baseUrl}/prestadores/${id}`, {
        method: 'PUT',
        headers: {
            'Content-Type': 'application/json',
            ...construirHeadersAutenticacion(),
        },
        body: JSON.stringify(datos),
    });

    const resultado = (await respuesta.json()) as RespuestaApi<IPrestador>;

    if (!respuesta.ok) {
        throw new Error(resultado.msj || 'No se pudo actualizar el prestador');
    }

    return resultado;
}

export async function eliminarPrestador(
    id: number,
    baseUrl: string = API_BASE_URL
): Promise<RespuestaApi<null>> {
    const headersAuth = construirHeadersAutenticacion();
    const opciones: RequestInit =
        Object.keys(headersAuth).length > 0
            ? { method: 'DELETE', headers: headersAuth }
            : { method: 'DELETE' };
    const respuesta = await fetchAutenticado(
        `${baseUrl}/prestadores/${id}`,
        opciones
    );

    const resultado = (await respuesta.json()) as RespuestaApi<null>;

    if (!respuesta.ok) {
        throw new Error(resultado.msj || 'No se pudo eliminar el prestador');
    }

    return resultado;
}

export async function obtenerCategorias(
    search?: string,
    baseUrl: string = API_BASE_URL
): Promise<RespuestaApi<ICategoria[]>> {
    const query =
        search && search.trim() !== ''
            ? `?search=${encodeURIComponent(search.trim())}`
            : '';
    const respuesta = await fetchConAutenticacionOpcional(
        `${baseUrl}/categorias${query}`
    );
    const resultado = (await respuesta.json()) as RespuestaApi<ICategoria[]>;

    if (!respuesta.ok) {
        throw new Error(
            resultado.msj || 'No se pudieron cargar las categorías'
        );
    }

    return resultado;
}
