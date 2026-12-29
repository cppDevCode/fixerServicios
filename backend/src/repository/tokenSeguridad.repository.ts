import {
    Prisma,
    PrismaClient,
    TipoTokenSeguridad as PrismaTipoTokenSeguridad,
    TokenSeguridad as PrismaTokenSeguridad,
} from '@prisma/client';
import { prisma as prismaDefault } from '../config/database';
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
        if (!token || token.usadoEn !== null) {
            return null;
        }
        token.usadoEn = new Date(fechaUso.getTime());
        return this.clonar(token);
    }
}

function mapearTokenPrisma(registro: PrismaTokenSeguridad): ITokenSeguridad {
    return {
        id: registro.id,
        usuarioId: registro.usuarioId,
        tipo: registro.tipo as TipoTokenSeguridad,
        codigoHash: registro.codigoHash,
        expiraEn: new Date(registro.expiraEn.getTime()),
        usadoEn: registro.usadoEn ? new Date(registro.usadoEn.getTime()) : null,
        intentos: registro.intentos,
        createdAt: new Date(registro.createdAt.getTime()),
    };
}

/**
 * Repositorio de Tokens de Seguridad respaldado por PostgreSQL mediante Prisma ORM.
 * Garantiza uso único condicional (WHERE usado_en IS NULL) e incremento atómico de intentos.
 */
export class PrismaTokenSeguridadRepository
    implements ITokenSeguridadRepository
{
    constructor(
        private readonly db: PrismaClient | Prisma.TransactionClient = prismaDefault
    ) {}

    async create(data: ICrearTokenSeguridad): Promise<ITokenSeguridad> {
        const creado = await this.db.tokenSeguridad.create({
            data: {
                usuarioId: data.usuarioId,
                tipo: data.tipo as PrismaTipoTokenSeguridad,
                codigoHash: data.codigoHash,
                expiraEn: new Date(data.expiraEn.getTime()),
                usadoEn: data.usadoEn ? new Date(data.usadoEn.getTime()) : null,
                intentos: data.intentos ?? 0,
                ...(data.createdAt
                    ? { createdAt: new Date(data.createdAt.getTime()) }
                    : {}),
            },
        });
        return mapearTokenPrisma(creado);
    }

    async findById(id: number): Promise<ITokenSeguridad | null> {
        const encontrado = await this.db.tokenSeguridad.findUnique({
            where: { id },
        });
        return encontrado ? mapearTokenPrisma(encontrado) : null;
    }

    async findByUsuarioYTipo(
        usuarioId: number,
        tipo: TipoTokenSeguridad
    ): Promise<ITokenSeguridad[]> {
        const registros = await this.db.tokenSeguridad.findMany({
            where: {
                usuarioId,
                tipo: tipo as PrismaTipoTokenSeguridad,
            },
            orderBy: { id: 'asc' },
        });
        return registros.map(mapearTokenPrisma);
    }

    async findUltimoPorUsuarioYTipo(
        usuarioId: number,
        tipo: TipoTokenSeguridad
    ): Promise<ITokenSeguridad | null> {
        const encontrado = await this.db.tokenSeguridad.findFirst({
            where: {
                usuarioId,
                tipo: tipo as PrismaTipoTokenSeguridad,
            },
            orderBy: { id: 'desc' },
        });
        return encontrado ? mapearTokenPrisma(encontrado) : null;
    }

    async findByCodigoHashYTipo(
        codigoHash: string,
        tipo: TipoTokenSeguridad
    ): Promise<ITokenSeguridad | null> {
        const encontrado = await this.db.tokenSeguridad.findFirst({
            where: {
                codigoHash,
                tipo: tipo as PrismaTipoTokenSeguridad,
            },
            orderBy: { id: 'desc' },
        });
        return encontrado ? mapearTokenPrisma(encontrado) : null;
    }

    async invalidarActivosPorUsuarioYTipo(
        usuarioId: number,
        tipo: TipoTokenSeguridad,
        fechaInvalidacion: Date = new Date()
    ): Promise<number> {
        const resultado = await this.db.tokenSeguridad.updateMany({
            where: {
                usuarioId,
                tipo: tipo as PrismaTipoTokenSeguridad,
                usadoEn: null,
            },
            data: {
                usadoEn: new Date(fechaInvalidacion.getTime()),
            },
        });
        return resultado.count;
    }

    async incrementarIntentos(id: number): Promise<ITokenSeguridad | null> {
        try {
            const actualizado = await this.db.tokenSeguridad.update({
                where: { id },
                data: {
                    intentos: {
                        increment: 1,
                    },
                },
            });
            return mapearTokenPrisma(actualizado);
        } catch (error: unknown) {
            if (
                error instanceof Prisma.PrismaClientKnownRequestError &&
                error.code === 'P2025'
            ) {
                return null;
            }
            throw error;
        }
    }

    async marcarUsado(
        id: number,
        fechaUso: Date = new Date()
    ): Promise<ITokenSeguridad | null> {
        const resultado = await this.db.tokenSeguridad.updateMany({
            where: {
                id,
                usadoEn: null,
            },
            data: {
                usadoEn: new Date(fechaUso.getTime()),
            },
        });

        if (resultado.count === 0) {
            return null;
        }

        const actualizado = await this.db.tokenSeguridad.findUnique({
            where: { id },
        });
        return actualizado ? mapearTokenPrisma(actualizado) : null;
    }
}

export const tokenSeguridadRepositorySingleton =
    new TokenSeguridadRepository();
export const tokenSeguridadPostgresRepositorySingleton =
    new PrismaTokenSeguridadRepository();
