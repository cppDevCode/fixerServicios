import {
    ICrearTokenSeguridad,
    ITokenSeguridad,
    ITokenSeguridadRepository,
    TipoTokenSeguridad,
} from '../interfaces/tokenSeguridad.interface';

export class TokenSeguridadRepository implements ITokenSeguridadRepository {
    private tokens: ITokenSeguridad[] = [];
    private siguienteId = 1;

    private clonar(token: ITokenSeguridad): ITokenSeguridad {
        return {
            ...token,
            expiraEn: new Date(token.expiraEn.getTime()),
            usadoEn: token.usadoEn ? new Date(token.usadoEn.getTime()) : null,
            createdAt: new Date(token.createdAt.getTime()),
        };
    }

    async create(data: ICrearTokenSeguridad): Promise<ITokenSeguridad> {
        const nuevoToken: ITokenSeguridad = {
            id: this.siguienteId++,
            usuarioId: data.usuarioId,
            tipo: data.tipo,
            codigoHash: data.codigoHash,
            expiraEn: new Date(data.expiraEn.getTime()),
            usadoEn: data.usadoEn ? new Date(data.usadoEn.getTime()) : null,
            intentos: data.intentos ?? 0,
            createdAt: data.createdAt
                ? new Date(data.createdAt.getTime())
                : new Date(),
        };

        this.tokens.push(nuevoToken);
        return this.clonar(nuevoToken);
    }

    async findById(id: number): Promise<ITokenSeguridad | null> {
        const encontrado = this.tokens.find((t) => t.id === id);
        return encontrado ? this.clonar(encontrado) : null;
    }

    async findByUsuarioYTipo(
        usuarioId: number,
        tipo: TipoTokenSeguridad
    ): Promise<ITokenSeguridad[]> {
        return this.tokens
            .filter((t) => t.usuarioId === usuarioId && t.tipo === tipo)
            .map((t) => this.clonar(t));
    }

    async findUltimoPorUsuarioYTipo(
        usuarioId: number,
        tipo: TipoTokenSeguridad
    ): Promise<ITokenSeguridad | null> {
        for (let i = this.tokens.length - 1; i >= 0; i--) {
            const actual = this.tokens[i];
            if (actual.usuarioId === usuarioId && actual.tipo === tipo) {
                return this.clonar(actual);
            }
        }
        return null;
    }

    async findByCodigoHashYTipo(
        codigoHash: string,
        tipo: TipoTokenSeguridad
    ): Promise<ITokenSeguridad | null> {
        const encontrado = this.tokens.find(
            (t) => t.codigoHash === codigoHash && t.tipo === tipo
        );
        return encontrado ? this.clonar(encontrado) : null;
    }

    async invalidarActivosPorUsuarioYTipo(
        usuarioId: number,
        tipo: TipoTokenSeguridad,
        fechaInvalidacion: Date = new Date()
    ): Promise<number> {
        let invalidados = 0;
        for (const token of this.tokens) {
            if (
                token.usuarioId === usuarioId &&
                token.tipo === tipo &&
                token.usadoEn === null
            ) {
                token.usadoEn = new Date(fechaInvalidacion.getTime());
                invalidados++;
            }
        }
        return invalidados;
    }

    async incrementarIntentos(id: number): Promise<ITokenSeguridad | null> {
        const token = this.tokens.find((t) => t.id === id);
        if (!token) {
            return null;
        }
        token.intentos += 1;
        return this.clonar(token);
    }

    async marcarUsado(
        id: number,
        fechaUso: Date = new Date()
    ): Promise<ITokenSeguridad | null> {
        const token = this.tokens.find((t) => t.id === id);
        if (!token) {
            return null;
        }
        token.usadoEn = new Date(fechaUso.getTime());
        return this.clonar(token);
    }
}

export const tokenSeguridadRepositorySingleton =
    new TokenSeguridadRepository();
