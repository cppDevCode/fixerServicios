import type {
    EstadoUsuario,
    IUsuario,
    RolUsuario,
} from '../interfaces/usuario.interface';
import { fetchAutenticado } from './api.service';
import {
    construirHeadersAutenticacion,
    obtenerUsuarioActual,
    type IUsuarioSesion,
} from './sesion.service';

export interface IFiltrosConsultaUsuarios {
    page?: number;
    limit?: number;
    search?: string;
    rol?: RolUsuario | '';
    estado?: EstadoUsuario | '';
}

export interface IMetaUsuarios {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
}

export interface IRespuestaListadoUsuarios {
    code: number;
    msg: string;
    data: IUsuario[];
    meta: IMetaUsuarios;
}

export const ETIQUETAS_ESTADO_USUARIO: Record<EstadoUsuario, string> = {
    VERIFICADO: 'Verificado',
    SIN_VERIFICAR: 'Sin verificar',
    BLOQUEADO: 'Bloqueado',
};

export function derivarEstadoUsuario(
    usuario: Pick<IUsuario, 'estado' | 'emailVerificado' | 'bloqueadoHasta'>,
    ahoraMs: number = Date.now()
): EstadoUsuario {
    if (
        usuario.estado === 'BLOQUEADO' ||
        usuario.estado === 'VERIFICADO' ||
        usuario.estado === 'SIN_VERIFICAR'
    ) {
        return usuario.estado;
    }

    if (usuario.bloqueadoHasta) {
        const hastaMs = new Date(usuario.bloqueadoHasta).getTime();
        if (Number.isFinite(hastaMs) && hastaMs > ahoraMs) {
            return 'BLOQUEADO';
        }
    }

    return usuario.emailVerificado ? 'VERIFICADO' : 'SIN_VERIFICAR';
}

export function construirQueryUsuarios(
    filtros: IFiltrosConsultaUsuarios = {}
): string {
    const params = new URLSearchParams();

    if (filtros.page !== undefined) {
        params.set('page', String(filtros.page));
    }
    if (filtros.limit !== undefined) {
        params.set('limit', String(filtros.limit));
    }
    if (filtros.search && filtros.search.trim() !== '') {
        params.set('search', filtros.search.trim());
    }
    if (filtros.rol) {
        params.set('rol', filtros.rol);
    }
    if (filtros.estado) {
        params.set('estado', filtros.estado);
    }

    return params.toString();
}

export async function obtenerUsuariosPaginados(
    filtros: IFiltrosConsultaUsuarios = {},
    usuarioActual: IUsuarioSesion | null = obtenerUsuarioActual(),
    signal?: AbortSignal,
    baseUrl: string = '/api/v1'
): Promise<{
    ok: boolean;
    status: number;
    body: Partial<IRespuestaListadoUsuarios>;
}> {
    const query = construirQueryUsuarios(filtros);
    const url = query ? `${baseUrl}/usuarios?${query}` : `${baseUrl}/usuarios`;

    const response = await fetchAutenticado(url, {
        method: 'GET',
        headers: {
            'Content-Type': 'application/json',
            ...construirHeadersAutenticacion(usuarioActual),
        },
        ...(signal ? { signal } : {}),
    });

    const body = (await response.json()) as Partial<IRespuestaListadoUsuarios>;
    return {
        ok: response.ok,
        status: response.status,
        body,
    };
}
