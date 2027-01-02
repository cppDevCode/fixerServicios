import {
    Prisma,
    PrismaClient,
    RolUsuario as PrismaRolUsuario,
    Usuario as PrismaUsuario,
} from '@prisma/client';
import { prisma as prismaDefault } from '../config/database';
import {
    EstadoUsuario,
    IFiltrosListadoUsuarios,
    IUsuario,
    RolUsuario,
} from '../interfaces/usuario.interface';
import { IUbicacion } from '../interfaces/ubicacion.interface';
import {
    PrismaUbicacionRepository,
    UbicacionRepository,
    ubicacionPostgresRepositorySingleton,
    ubicacionRepositorySingleton,
} from './ubicacion.repository';

export interface IBloqueoUsuarioActivo {
    bloqueadoHasta: string;
    minutosRestantes: number;
}

export interface IDatosUbicacionBusqueda {
    pais?: string;
    provincia?: string;
    localidad?: string;
    codigoPostal?: string;
    radio?: number;
}

export interface IResultadoPaginadoUsuarios {
    usuarios: IUsuario[];
    total: number;
}

export function derivarEstadoUsuario(
    usuario: Pick<IUsuario, 'emailVerificado' | 'bloqueadoHasta'>,
    ahoraMs: number = Date.now()
): EstadoUsuario {
    if (usuario.bloqueadoHasta) {
        const hastaMs = new Date(usuario.bloqueadoHasta).getTime();
        if (Number.isFinite(hastaMs) && hastaMs > ahoraMs) {
            return 'BLOQUEADO';
        }
    }
    return usuario.emailVerificado ? 'VERIFICADO' : 'SIN_VERIFICAR';
}

export interface IUsuarioRepository {
    findAll(): Promise<IUsuario[]>;
    findPaginado(
        filtros: IFiltrosListadoUsuarios
    ): Promise<IResultadoPaginadoUsuarios>;
    findById(id: number): Promise<IUsuario | undefined>;
    findByEmail(email: string): Promise<IUsuario | undefined>;
    existsById(id: number): Promise<boolean>;
    obtenerBloqueoActivo(
        usuarioId?: number,
        prestadorId?: number,
        ahoraMs?: number
    ): Promise<IBloqueoUsuarioActivo | null>;
    requiereCambioPassword(
        usuarioId?: number,
        prestadorId?: number
    ): Promise<boolean>;
    desvincularPrestador(prestadorId: number): Promise<void>;
    update(
        id: number,
        data: Partial<Omit<IUsuario, 'id' | 'createdAt'>>
    ): Promise<IUsuario | null>;
    create(data: Omit<IUsuario, 'id' | 'createdAt'>): Promise<IUsuario>;
    delete(id: number): Promise<boolean>;
    findUbicacionById(id: number): Promise<IUbicacion | undefined>;
    findAllUbicaciones(): Promise<IUbicacion[]>;
    findOrCreateUbicacion(datos: IDatosUbicacionBusqueda): Promise<IUbicacion>;
}

// Mock normalizado de Usuarios (IDs numéricos homogéneos con RESENA.usuarioId y PRESTADOR.id)
// Incluye clientes 3..7 referenciados en resena.mock.ts para garantizar integridad referencial.
const PASSWORD_HASH_MOCK_POR_DEFECTO =
    '$2b$10$EyRMxD7DoRdsyGmEc32KZ.fK0ENF8Hn/mpbDcChI/wE7oZaq4Vge.';

export const usuariosMock: IUsuario[] = [
    {
        id: 1,
        nombre: 'Bruna',
        apellido: 'Ramírez',
        email: 'bruna@example.com',
        passwordHash: PASSWORD_HASH_MOCK_POR_DEFECTO,
        rol: 'ADMIN',
        ubicacionId: 1,
        preguntaSecreta: '¿Nombre de tu primera mascota?',
        respuestaSecretaHash: 'Firulais',
        createdAt: new Date('2026-01-01T10:00:00.000Z').toISOString(),
    },
    {
        id: 2,
        nombre: 'Carlos',
        apellido: 'Gómez',
        email: 'carlos@example.com',
        passwordHash: PASSWORD_HASH_MOCK_POR_DEFECTO,
        rol: 'PRESTADOR',
        prestadorId: 1,
        ubicacionId: 1,
        preguntaSecreta: '¿Ciudad de nacimiento?',
        respuestaSecretaHash: 'Cordoba',
        createdAt: new Date('2026-01-01T10:05:00.000Z').toISOString(),
    },
    {
        id: 3,
        nombre: 'Berta',
        apellido: 'Martínez',
        email: 'berta@example.com',
        passwordHash: PASSWORD_HASH_MOCK_POR_DEFECTO,
        rol: 'USUARIO',
        ubicacionId: 3,
        preguntaSecreta: '¿Nombre de tu primera mascota?',
        respuestaSecretaHash: 'Luna',
        createdAt: new Date('2026-01-01T10:10:00.000Z').toISOString(),
    },
    {
        id: 4,
        nombre: 'Lucas',
        apellido: 'Pereyra',
        email: 'lucas@example.com',
        passwordHash: PASSWORD_HASH_MOCK_POR_DEFECTO,
        rol: 'USUARIO',
        ubicacionId: 2,
        preguntaSecreta: '¿Ciudad de nacimiento?',
        respuestaSecretaHash: 'La Plata',
        createdAt: new Date('2026-01-01T10:15:00.000Z').toISOString(),
    },
    {
        id: 5,
        nombre: 'Mariana',
        apellido: 'Sosa',
        email: 'mariana@example.com',
        passwordHash: PASSWORD_HASH_MOCK_POR_DEFECTO,
        rol: 'USUARIO',
        ubicacionId: 4,
        preguntaSecreta: '¿Nombre de tu primera mascota?',
        respuestaSecretaHash: 'Toby',
        createdAt: new Date('2026-01-01T10:20:00.000Z').toISOString(),
    },
    {
        id: 6,
        nombre: 'Nicolás',
        apellido: 'Herrera',
        email: 'nicolas@example.com',
        passwordHash: PASSWORD_HASH_MOCK_POR_DEFECTO,
        rol: 'USUARIO',
        ubicacionId: 5,
        preguntaSecreta: '¿Ciudad de nacimiento?',
        respuestaSecretaHash: 'Mendoza',
        createdAt: new Date('2026-01-01T10:25:00.000Z').toISOString(),
    },
    {
        id: 7,
        nombre: 'Florencia',
        apellido: 'Díaz',
        email: 'florencia@example.com',
        passwordHash: PASSWORD_HASH_MOCK_POR_DEFECTO,
        rol: 'USUARIO',
        ubicacionId: 1,
        preguntaSecreta: '¿Nombre de tu primera mascota?',
        respuestaSecretaHash: 'Milo',
        createdAt: new Date('2026-01-01T10:30:00.000Z').toISOString(),
    },
];

export class UsuarioRepository implements IUsuarioRepository {
    private usuarios: IUsuario[] = usuariosMock.map((u) => ({ ...u }));

    constructor(
        private readonly ubicacionRepo: UbicacionRepository = ubicacionRepositorySingleton
    ) {}

    async findAll(): Promise<IUsuario[]> {
        return this.usuarios.map((u) => ({ ...u }));
    }

    async findPaginado(
        filtros: IFiltrosListadoUsuarios
    ): Promise<IResultadoPaginadoUsuarios> {
        const ahoraMs = (filtros.ahora ?? new Date()).getTime();
        const termino = filtros.search?.trim().toLowerCase() ?? '';

        const filtrados = this.usuarios.filter((u) => {
            if (termino) {
                const coincideTexto =
                    u.nombre.toLowerCase().includes(termino) ||
                    u.apellido.toLowerCase().includes(termino) ||
                    u.email.toLowerCase().includes(termino);
                if (!coincideTexto) {
                    return false;
                }
            }

            if (filtros.rol && u.rol !== filtros.rol) {
                return false;
            }

            if (filtros.estado) {
                if (derivarEstadoUsuario(u, ahoraMs) !== filtros.estado) {
                    return false;
                }
            }

            return true;
        });

        const page = Math.max(1, Math.trunc(filtros.page) || 1);
        const limit = Math.max(1, Math.trunc(filtros.limit) || 10);
        const startIndex = (page - 1) * limit;

        return {
            usuarios: filtrados
                .slice(startIndex, startIndex + limit)
                .map((u) => ({ ...u })),
            total: filtrados.length,
        };
    }

    async findById(id: number): Promise<IUsuario | undefined> {
        const encontrado = this.usuarios.find((u) => u.id === id);
        return encontrado ? { ...encontrado } : undefined;
    }

    async existsById(id: number): Promise<boolean> {
        return this.usuarios.some((u) => u.id === id);
    }

    async obtenerBloqueoActivo(
        usuarioId?: number,
        prestadorId?: number,
        ahoraMs: number = Date.now()
    ): Promise<IBloqueoUsuarioActivo | null> {
        const usuario =
            usuarioId !== undefined
                ? this.usuarios.find((u) => u.id === usuarioId)
                : prestadorId !== undefined
                  ? this.usuarios.find((u) => u.prestadorId === prestadorId)
                  : undefined;
        if (!usuario?.bloqueadoHasta) {
            return null;
        }
        const hastaMs = new Date(usuario.bloqueadoHasta).getTime();
        if (!Number.isFinite(hastaMs) || ahoraMs >= hastaMs) {
            return null;
        }
        const minutosRestantes = Math.max(
            1,
            Math.ceil((hastaMs - ahoraMs) / 60000)
        );
        return {
            bloqueadoHasta: usuario.bloqueadoHasta,
            minutosRestantes,
        };
    }

    async requiereCambioPassword(
        usuarioId?: number,
        prestadorId?: number
    ): Promise<boolean> {
        const usuario =
            usuarioId !== undefined
                ? this.usuarios.find((u) => u.id === usuarioId)
                : prestadorId !== undefined
                  ? this.usuarios.find((u) => u.prestadorId === prestadorId)
                  : undefined;
        return Boolean(usuario?.debeCambiarPassword);
    }

    async desvincularPrestador(prestadorId: number): Promise<void> {
        for (const usuario of this.usuarios) {
            if (usuario.prestadorId === prestadorId) {
                usuario.prestadorId = undefined;
            }
        }
    }

    async findByEmail(email: string): Promise<IUsuario | undefined> {
        const emailNormalizado = email.trim().toLowerCase();
        const encontrado = this.usuarios.find(
            (u) => u.email.trim().toLowerCase() === emailNormalizado
        );
        return encontrado ? { ...encontrado } : undefined;
    }

    async update(
        id: number,
        data: Partial<Omit<IUsuario, 'id' | 'createdAt'>>
    ): Promise<IUsuario | null> {
        const index = this.usuarios.findIndex((u) => u.id === id);
        if (index === -1) return null;

        this.usuarios[index] = {
            ...this.usuarios[index],
            ...data,
            id,
            updatedAt: new Date().toISOString(),
        };
        return { ...this.usuarios[index] };
    }

    async create(data: Omit<IUsuario, 'id' | 'createdAt'>): Promise<IUsuario> {
        const nuevoId = this.siguienteId();
        const nuevoUsuario: IUsuario = {
            ...data,
            id: nuevoId,
            createdAt: new Date().toISOString(),
        };
        this.usuarios.push(nuevoUsuario);
        return { ...nuevoUsuario };
    }

    async delete(id: number): Promise<boolean> {
        const index = this.usuarios.findIndex((u) => u.id === id);
        if (index === -1) return false;
        this.usuarios.splice(index, 1);
        return true;
    }

    async findUbicacionById(id: number): Promise<IUbicacion | undefined> {
        return this.ubicacionRepo.findById(id);
    }

    async findAllUbicaciones(): Promise<IUbicacion[]> {
        return this.ubicacionRepo.findAll();
    }

    async findOrCreateUbicacion(
        datos: IDatosUbicacionBusqueda
    ): Promise<IUbicacion> {
        return this.ubicacionRepo.findOrCreate(datos);
    }

    private siguienteId(): number {
        return this.usuarios.reduce((max, u) => Math.max(max, u.id), 0) + 1;
    }
}

function mapearUsuarioPrisma(registro: PrismaUsuario): IUsuario {
    const tieneTelefono =
        registro.telefonoCodPais !== null ||
        registro.telefonoCodArea !== null ||
        registro.telefonoNro !== null;

    return {
        id: registro.id,
        nombre: registro.nombre,
        apellido: registro.apellido,
        email: registro.email,
        passwordHash: registro.passwordHash,
        rol: registro.rol as RolUsuario,
        emailVerificado: registro.emailVerificado,
        ...(registro.prestadorId !== null
            ? { prestadorId: registro.prestadorId }
            : {}),
        ...(registro.ubicacionId !== null
            ? { ubicacionId: registro.ubicacionId }
            : {}),
        ...(tieneTelefono
            ? {
                  telefono: {
                      codPais: registro.telefonoCodPais ?? '+54',
                      codArea: registro.telefonoCodArea ?? '',
                      nroTelefono: registro.telefonoNro ?? '',
                  },
              }
            : {}),
        ...(registro.fechaNacimiento !== null
            ? { fechaNacimiento: registro.fechaNacimiento }
            : {}),
        ...(registro.preguntaSecreta !== null
            ? { preguntaSecreta: registro.preguntaSecreta }
            : {}),
        ...(registro.respuestaSecretaHash !== null
            ? { respuestaSecretaHash: registro.respuestaSecretaHash }
            : {}),
        intentosFallidosPassword: registro.intentosFallidosPassword,
        ...(registro.bloqueadoHasta !== null
            ? { bloqueadoHasta: registro.bloqueadoHasta.toISOString() }
            : {}),
        debeCambiarPassword: registro.debeCambiarPassword,
        createdAt: registro.createdAt.toISOString(),
        updatedAt: registro.updatedAt.toISOString(),
    };
}

/**
 * Repositorio de Usuarios respaldado por PostgreSQL mediante Prisma ORM.
 * Mantiene la misma interfaz asíncrona que el repositorio en memoria.
 */
export class PrismaUsuarioRepository implements IUsuarioRepository {
    private readonly ubicacionRepo: PrismaUbicacionRepository;

    constructor(
        private readonly db: PrismaClient | Prisma.TransactionClient = prismaDefault,
        ubicacionRepo?: PrismaUbicacionRepository
    ) {
        this.ubicacionRepo =
            ubicacionRepo ??
            (db === prismaDefault
                ? ubicacionPostgresRepositorySingleton
                : new PrismaUbicacionRepository(db));
    }

    async findAll(): Promise<IUsuario[]> {
        const registros = await this.db.usuario.findMany({
            orderBy: { id: 'asc' },
        });
        return registros.map(mapearUsuarioPrisma);
    }

    async findPaginado(
        filtros: IFiltrosListadoUsuarios
    ): Promise<IResultadoPaginadoUsuarios> {
        const ahora = filtros.ahora ?? new Date();
        const condicionesAnd: Prisma.UsuarioWhereInput[] = [];

        const termino = filtros.search?.trim();
        if (termino) {
            condicionesAnd.push({
                OR: [
                    { nombre: { contains: termino, mode: 'insensitive' } },
                    { apellido: { contains: termino, mode: 'insensitive' } },
                    { email: { contains: termino, mode: 'insensitive' } },
                ],
            });
        }

        if (filtros.rol) {
            condicionesAnd.push({
                rol: filtros.rol as PrismaRolUsuario,
            });
        }

        if (filtros.estado === 'BLOQUEADO') {
            condicionesAnd.push({
                bloqueadoHasta: { gt: ahora },
            });
        } else if (filtros.estado === 'VERIFICADO') {
            condicionesAnd.push({
                emailVerificado: true,
                OR: [
                    { bloqueadoHasta: null },
                    { bloqueadoHasta: { lte: ahora } },
                ],
            });
        } else if (filtros.estado === 'SIN_VERIFICAR') {
            condicionesAnd.push({
                emailVerificado: false,
                OR: [
                    { bloqueadoHasta: null },
                    { bloqueadoHasta: { lte: ahora } },
                ],
            });
        }

        const where: Prisma.UsuarioWhereInput =
            condicionesAnd.length > 0 ? { AND: condicionesAnd } : {};

        const page = Math.max(1, Math.trunc(filtros.page) || 1);
        const limit = Math.max(1, Math.trunc(filtros.limit) || 10);
        const skip = (page - 1) * limit;

        const [total, registros] = await Promise.all([
            this.db.usuario.count({ where }),
            this.db.usuario.findMany({
                where,
                orderBy: { id: 'asc' },
                skip,
                take: limit,
            }),
        ]);

        return {
            usuarios: registros.map(mapearUsuarioPrisma),
            total,
        };
    }

    async findById(id: number): Promise<IUsuario | undefined> {
        const encontrado = await this.db.usuario.findUnique({
            where: { id },
        });
        return encontrado ? mapearUsuarioPrisma(encontrado) : undefined;
    }

    async findByEmail(email: string): Promise<IUsuario | undefined> {
        const emailLimpio = email.trim();
        if (!emailLimpio) {
            return undefined;
        }

        const encontrado = await this.db.usuario.findFirst({
            where: {
                email: {
                    equals: emailLimpio,
                    mode: 'insensitive',
                },
            },
        });
        return encontrado ? mapearUsuarioPrisma(encontrado) : undefined;
    }

    async existsById(id: number): Promise<boolean> {
        const cantidad = await this.db.usuario.count({
            where: { id },
        });
        return cantidad > 0;
    }

    private async buscarPorUsuarioOPrestador(
        usuarioId?: number,
        prestadorId?: number
    ): Promise<PrismaUsuario | null> {
        if (usuarioId !== undefined) {
            return this.db.usuario.findUnique({
                where: { id: usuarioId },
            });
        }
        if (prestadorId !== undefined) {
            return this.db.usuario.findUnique({
                where: { prestadorId },
            });
        }
        return null;
    }

    async obtenerBloqueoActivo(
        usuarioId?: number,
        prestadorId?: number,
        ahoraMs: number = Date.now()
    ): Promise<IBloqueoUsuarioActivo | null> {
        const usuario = await this.buscarPorUsuarioOPrestador(
            usuarioId,
            prestadorId
        );
        if (!usuario?.bloqueadoHasta) {
            return null;
        }

        const hastaMs = usuario.bloqueadoHasta.getTime();
        if (!Number.isFinite(hastaMs) || ahoraMs >= hastaMs) {
            return null;
        }

        const minutosRestantes = Math.max(
            1,
            Math.ceil((hastaMs - ahoraMs) / 60000)
        );
        return {
            bloqueadoHasta: usuario.bloqueadoHasta.toISOString(),
            minutosRestantes,
        };
    }

    async requiereCambioPassword(
        usuarioId?: number,
        prestadorId?: number
    ): Promise<boolean> {
        const usuario = await this.buscarPorUsuarioOPrestador(
            usuarioId,
            prestadorId
        );
        return Boolean(usuario?.debeCambiarPassword);
    }

    async desvincularPrestador(prestadorId: number): Promise<void> {
        await this.db.usuario.updateMany({
            where: { prestadorId },
            data: { prestadorId: null },
        });
    }

    async update(
        id: number,
        data: Partial<Omit<IUsuario, 'id' | 'createdAt'>>
    ): Promise<IUsuario | null> {
        const actual = await this.db.usuario.findUnique({
            where: { id },
        });
        if (!actual) {
            return null;
        }

        const tieneProp = (clave: keyof Partial<Omit<IUsuario, 'id' | 'createdAt'>>) =>
            Object.prototype.hasOwnProperty.call(data, clave);

        const datosUpdate: Prisma.UsuarioUncheckedUpdateInput = {};

        if (data.nombre !== undefined) datosUpdate.nombre = data.nombre;
        if (data.apellido !== undefined) datosUpdate.apellido = data.apellido;
        if (data.email !== undefined) datosUpdate.email = data.email.trim();
        if (data.passwordHash !== undefined) {
            datosUpdate.passwordHash = data.passwordHash;
        }
        if (data.rol !== undefined) {
            datosUpdate.rol = data.rol as PrismaRolUsuario;
        }
        if (data.emailVerificado !== undefined) {
            datosUpdate.emailVerificado = data.emailVerificado;
        }
        if (tieneProp('prestadorId')) {
            datosUpdate.prestadorId = data.prestadorId ?? null;
        }
        if (tieneProp('ubicacionId')) {
            datosUpdate.ubicacionId = data.ubicacionId ?? null;
        }
        if (tieneProp('telefono')) {
            datosUpdate.telefonoCodPais = data.telefono?.codPais ?? null;
            datosUpdate.telefonoCodArea = data.telefono?.codArea ?? null;
            datosUpdate.telefonoNro = data.telefono?.nroTelefono ?? null;
        }
        if (tieneProp('fechaNacimiento')) {
            datosUpdate.fechaNacimiento = data.fechaNacimiento ?? null;
        }
        if (tieneProp('preguntaSecreta')) {
            datosUpdate.preguntaSecreta = data.preguntaSecreta ?? null;
        }
        if (tieneProp('respuestaSecretaHash')) {
            datosUpdate.respuestaSecretaHash =
                data.respuestaSecretaHash ?? null;
        }
        if (data.intentosFallidosPassword !== undefined) {
            datosUpdate.intentosFallidosPassword =
                data.intentosFallidosPassword;
        }
        if (tieneProp('bloqueadoHasta')) {
            datosUpdate.bloqueadoHasta = data.bloqueadoHasta
                ? new Date(data.bloqueadoHasta)
                : null;
        }
        if (data.debeCambiarPassword !== undefined) {
            datosUpdate.debeCambiarPassword = Boolean(data.debeCambiarPassword);
        }

        const actualizado = await this.db.usuario.update({
            where: { id },
            data: datosUpdate,
        });

        return mapearUsuarioPrisma(actualizado);
    }

    async create(data: Omit<IUsuario, 'id' | 'createdAt'>): Promise<IUsuario> {
        const creado = await this.db.usuario.create({
            data: {
                nombre: data.nombre,
                apellido: data.apellido,
                email: data.email.trim(),
                passwordHash: data.passwordHash,
                rol: data.rol as PrismaRolUsuario,
                emailVerificado: data.emailVerificado ?? false,
                prestadorId: data.prestadorId ?? null,
                ubicacionId: data.ubicacionId ?? null,
                telefonoCodPais: data.telefono?.codPais ?? null,
                telefonoCodArea: data.telefono?.codArea ?? null,
                telefonoNro: data.telefono?.nroTelefono ?? null,
                fechaNacimiento: data.fechaNacimiento ?? null,
                preguntaSecreta: data.preguntaSecreta ?? null,
                respuestaSecretaHash: data.respuestaSecretaHash ?? null,
                intentosFallidosPassword: data.intentosFallidosPassword ?? 0,
                bloqueadoHasta: data.bloqueadoHasta
                    ? new Date(data.bloqueadoHasta)
                    : null,
                debeCambiarPassword: Boolean(data.debeCambiarPassword),
            },
        });

        return mapearUsuarioPrisma(creado);
    }

    async delete(id: number): Promise<boolean> {
        const actual = await this.db.usuario.findUnique({
            where: { id },
        });
        if (!actual) {
            return false;
        }

        await this.db.usuario.delete({
            where: { id },
        });
        return true;
    }

    async findUbicacionById(id: number): Promise<IUbicacion | undefined> {
        return this.ubicacionRepo.findById(id);
    }

    async findAllUbicaciones(): Promise<IUbicacion[]> {
        return this.ubicacionRepo.findAll();
    }

    async findOrCreateUbicacion(
        datos: IDatosUbicacionBusqueda
    ): Promise<IUbicacion> {
        return this.ubicacionRepo.findOrCreate(datos);
    }
}

export const usuarioRepositorySingleton = new UsuarioRepository();
export const usuarioPostgresRepositorySingleton = new PrismaUsuarioRepository();
