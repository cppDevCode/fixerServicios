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

export async function conectarBaseDatos(): Promise<void> {
    await prisma.$connect();
}

export async function desconectarBaseDatos(): Promise<void> {
    await prisma.$disconnect();
}
