import bcrypt from 'bcryptjs';

const COSTO_PRODUCCION = 10;
const COSTO_TEST = 4;

function obtenerCosto(): number {
    return process.env.NODE_ENV === 'test' ? COSTO_TEST : COSTO_PRODUCCION;
}

export async function hashearPassword(plana: string): Promise<string> {
    return bcrypt.hash(plana, obtenerCosto());
}

export async function compararPassword(
    plana: string,
    hash: string
): Promise<boolean> {
    return bcrypt.compare(plana, hash);
}
