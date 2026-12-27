import { PrismaClient } from '@prisma/client';

const globalParaPrisma = globalThis as unknown as {
    prisma?: PrismaClient;
};

export const prisma: PrismaClient =
    globalParaPrisma.prisma ??
    new PrismaClient({
        log:
            process.env.NODE_ENV === 'development'
                ? ['warn', 'error']
                : ['error'],
    });

if (process.env.NODE_ENV !== 'production') {
    globalParaPrisma.prisma = prisma;
}

/**
 * Determina si el motor de persistencia activo debe consultar PostgreSQL mediante Prisma.
 * - `USE_POSTGRES=true` fuerza PostgreSQL (incluso en suites de integración con NODE_ENV=test).
 * - `USE_POSTGRES=false` fuerza adaptadores en memoria.
 * - Por defecto, en `development` y `production` usa PostgreSQL siempre que `DATABASE_URL` esté definida,
 *   y en `test` usa adaptadores aislados en memoria para no requerir socket externo en pruebas unitarias.
 */
export function esPersistenciaPostgresActiva(): boolean {
    const modoForzado = process.env.USE_POSTGRES?.trim().toLowerCase();
    if (modoForzado === 'true') {
        return true;
    }
    if (modoForzado === 'false') {
        return false;
    }
    if (process.env.NODE_ENV === 'test') {
        return false;
    }
    return Boolean(process.env.DATABASE_URL?.trim());
}

export async function conectarBaseDatos(): Promise<void> {
    await prisma.$connect();
}

export async function desconectarBaseDatos(): Promise<void> {
    await prisma.$disconnect();
}
