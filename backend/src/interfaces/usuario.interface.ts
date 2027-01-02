import { ITelefono } from './prestador.interface';
import { IUbicacion } from './ubicacion.interface';

export type RolUsuario = 'USUARIO' | 'PRESTADOR' | 'ADMIN';

export type EstadoUsuario = 'BLOQUEADO' | 'VERIFICADO' | 'SIN_VERIFICAR';

export const ROLES_USUARIO_VALIDOS: readonly RolUsuario[] = [
    'ADMIN',
    'PRESTADOR',
    'USUARIO',
];

export const ESTADOS_USUARIO_VALIDOS: readonly EstadoUsuario[] = [
    'BLOQUEADO',
    'VERIFICADO',
    'SIN_VERIFICAR',
];

export interface IFiltrosListadoUsuarios {
    page: number;
    limit: number;
    search?: string;
    rol?: RolUsuario;
    estado?: EstadoUsuario;
    ahora?: Date;
}

/**
 * Entidad normalizada almacenada en el repositorio de Usuarios.
 * La geografía (código postal, localidad, provincia y radio de cobertura)
 * se referencia exclusivamente mediante ubicacionId -> UBICACION.id.
 */
export interface IUsuario {
    id: number;
    nombre: string;
    apellido: string;
    email: string;
    passwordHash: string;
    rol: RolUsuario;
    emailVerificado?: boolean;
    prestadorId?: number;
    ubicacionId?: number;
    telefono?: ITelefono;
    fechaNacimiento?: string;
    preguntaSecreta?: string;
    respuestaSecretaHash?: string;
    intentosFallidosPassword?: number;
    bloqueadoHasta?: string;
    debeCambiarPassword?: boolean;
    createdAt: string;
    updatedAt?: string;
}

/**
 * Proyección segura de Usuario para respuestas HTTP (sin hashes sensibles)
 * enriquecida con datos de su UBICACION asociada.
 */
export interface IUsuarioPublico
    extends Omit<
        IUsuario,
        'passwordHash' | 'respuestaSecretaHash' | 'intentosFallidosPassword'
    > {
    estado?: EstadoUsuario;
    ubicacion?: IUbicacion;
    codigoPostal?: string;
    radio?: number;
}

export interface IActualizarUsuarioPayload {
    nombre?: string;
    apellido?: string;
    email?: string;
    telefono?: ITelefono;
    fechaNacimiento?: string;
    ubicacionId?: number;
    codigoPostal?: string;
    radio?: number;
    provincia?: string;
    localidad?: string;
}
