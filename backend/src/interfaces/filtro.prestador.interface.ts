import { IPrestador } from './prestador.interface';

export interface IFiltrosPrestador {
    page?: number;
    limit?: number;
    rubro?: string;
    provincia?: string;
    localidad?: string;
    search?: string;
    matriculado?: boolean;
    garantia?: boolean;
    ratingMin?: number;
    sortBy?: keyof IPrestador;
    order?: 'asc' | 'desc';
}
