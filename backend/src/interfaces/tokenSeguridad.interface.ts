export type TipoTokenSeguridad =
    | 'OTP_REGISTRO'
    | 'OTP_LOGIN'
    | 'RESET_PASSWORD';

export interface ITokenSeguridad {
    id: number;
    usuarioId: number;
    tipo: TipoTokenSeguridad;
    codigoHash: string;
    expiraEn: Date;
    usadoEn: Date | null;
    intentos: number;
    createdAt: Date;
}

export interface ICrearTokenSeguridad {
    usuarioId: number;
    tipo: TipoTokenSeguridad;
    codigoHash: string;
    expiraEn: Date;
    usadoEn?: Date | null;
    intentos?: number;
    createdAt?: Date;
}

export interface ITokenSeguridadRepository {
    create(data: ICrearTokenSeguridad): Promise<ITokenSeguridad>;
    findById(id: number): Promise<ITokenSeguridad | null>;
    findByUsuarioYTipo(
        usuarioId: number,
        tipo: TipoTokenSeguridad
    ): Promise<ITokenSeguridad[]>;
    findUltimoPorUsuarioYTipo(
        usuarioId: number,
        tipo: TipoTokenSeguridad
    ): Promise<ITokenSeguridad | null>;
    findByCodigoHashYTipo(
        codigoHash: string,
        tipo: TipoTokenSeguridad
    ): Promise<ITokenSeguridad | null>;
    invalidarActivosPorUsuarioYTipo(
        usuarioId: number,
        tipo: TipoTokenSeguridad,
        fechaInvalidacion?: Date
    ): Promise<number>;
    incrementarIntentos(id: number): Promise<ITokenSeguridad | null>;
    marcarUsado(id: number, fechaUso?: Date): Promise<ITokenSeguridad | null>;
}
