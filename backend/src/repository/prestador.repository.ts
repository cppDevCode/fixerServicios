import { Prestador, Prisma, PrismaClient } from '@prisma/client';
import { prisma as prismaDefault } from '../config/database';
import { IFiltrosPrestador } from '../interfaces/filtro.prestador.interface';
import {
    IPrestador,
    IPrestadorEntidad,
} from '../interfaces/prestador.interface';

const normalizarSql = (texto: string): string =>
    texto
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();

const MOCK_PRESTADORES: IPrestadorEntidad[] = [
    { id: 1, nombre: 'Carlos', apellido: 'Gómez', fotoUrl: 'https://randomuser.me/api/portraits/men/32.jpg', matricula: 'MAT-1001', aniosExperiencia: 10, acercaDe: 'Especialista en cañerías y filtraciones urgentes', ofreceGarantia: true, categoriaId: 1, ubicacionId: 1, telefono: { codPais: '+54', codArea: '11', nroTelefono: '40001001' } },
    { id: 2, nombre: 'Lucía', apellido: 'Fernández', fotoUrl: 'https://randomuser.me/api/portraits/women/44.jpg', matricula: 'MAT-1002', aniosExperiencia: 6, acercaDe: 'Instalaciones eléctricas domiciliarias e industriales', ofreceGarantia: true, categoriaId: 2, ubicacionId: 2, telefono: { codPais: '+54', codArea: '11', nroTelefono: '40001002' } },
    { id: 3, nombre: 'Martín', apellido: 'Rodríguez', fotoUrl: 'https://randomuser.me/api/portraits/men/45.jpg', matricula: 'MAT-1003', aniosExperiencia: 12, acercaDe: 'Gasista matriculado, planos e instalaciones', ofreceGarantia: true, categoriaId: 3, ubicacionId: 3, telefono: { codPais: '+54', codArea: '11', nroTelefono: '40001003' } },
    { id: 4, nombre: 'Ana', apellido: 'López', aniosExperiencia: 4, acercaDe: 'Pintura interior, exterior y revestimientos plásticos', ofreceGarantia: false, categoriaId: 4, ubicacionId: 1, telefono: { codPais: '+54', codArea: '11', nroTelefono: '40001004' } },
    { id: 5, nombre: 'Jorge', apellido: 'Martínez', fotoUrl: 'https://randomuser.me/api/portraits/men/52.jpg', matricula: 'MAT-1005', aniosExperiencia: 15, acercaDe: 'Plomería integral, termotanques y bombas presurizadoras', ofreceGarantia: true, categoriaId: 1, ubicacionId: 4, telefono: { codPais: '+54', codArea: '11', nroTelefono: '40001005' } },
    { id: 6, nombre: 'Sofía', apellido: 'Pérez', fotoUrl: 'https://randomuser.me/api/portraits/women/68.jpg', aniosExperiencia: 8, acercaDe: 'Muebles a medida y restauración en madera', ofreceGarantia: true, categoriaId: 5, ubicacionId: 5, telefono: { codPais: '+54', codArea: '11', nroTelefono: '40001006' } },
    { id: 7, nombre: 'Diego', apellido: 'Sánchez', fotoUrl: 'https://randomuser.me/api/portraits/men/22.jpg', matricula: 'MAT-1007', aniosExperiencia: 5, acercaDe: 'Destapaciones y reparación de pérdidas de agua', ofreceGarantia: true, categoriaId: 1, ubicacionId: 6, telefono: { codPais: '+54', codArea: '11', nroTelefono: '40001007' } },
    { id: 8, nombre: 'Valentina', apellido: 'Romero', fotoUrl: 'https://randomuser.me/api/portraits/women/33.jpg', matricula: 'MAT-1008', aniosExperiencia: 9, acercaDe: 'Tableros eléctricos, disyuntores y cableado completo', ofreceGarantia: true, categoriaId: 2, ubicacionId: 3, telefono: { codPais: '+54', codArea: '11', nroTelefono: '40001008' } },
    { id: 9, nombre: 'Miguel', apellido: 'Torres', fotoUrl: 'https://randomuser.me/api/portraits/men/61.jpg', aniosExperiencia: 20, acercaDe: 'Albañilería general, refacciones y techos', ofreceGarantia: true, categoriaId: 6, ubicacionId: 4, telefono: { codPais: '+54', codArea: '11', nroTelefono: '40001009' } },
    { id: 10, nombre: 'Camila', apellido: 'Díaz', aniosExperiencia: 3, acercaDe: 'Mantenimiento de jardines, poda y riego automático', ofreceGarantia: false, categoriaId: 7, ubicacionId: 1, telefono: { codPais: '+54', codArea: '11', nroTelefono: '40001010' } },
    { id: 11, nombre: 'Ricardo', apellido: 'Ruiz', fotoUrl: 'https://randomuser.me/api/portraits/men/75.jpg', matricula: 'MAT-1011', aniosExperiencia: 11, acercaDe: 'Cerrajería 24hs, apertura de puertas y cambio de combinación', ofreceGarantia: true, categoriaId: 8, ubicacionId: 5, telefono: { codPais: '+54', codArea: '11', nroTelefono: '40001011' } },
    { id: 12, nombre: 'Paula', apellido: 'Flores', fotoUrl: 'https://randomuser.me/api/portraits/women/26.jpg', matricula: 'MAT-1012', aniosExperiencia: 7, acercaDe: 'Instalación y service de aire acondicionado split', ofreceGarantia: true, categoriaId: 9, ubicacionId: 2, telefono: { codPais: '+54', codArea: '11', nroTelefono: '40001012' } },
    { id: 13, nombre: 'Fernando', apellido: 'Acosta', fotoUrl: 'https://randomuser.me/api/portraits/men/83.jpg', matricula: 'MAT-1013', aniosExperiencia: 14, acercaDe: 'Plomero y gasista, remodelación de baños y cocinas', ofreceGarantia: true, categoriaId: 1, ubicacionId: 3, telefono: { codPais: '+54', codArea: '11', nroTelefono: '40001013' } },
    { id: 14, nombre: 'Elena', apellido: 'Morales', fotoUrl: 'https://randomuser.me/api/portraits/women/55.jpg', aniosExperiencia: 6, acercaDe: 'Impermeabilización de terrazas y pintura de frentes', ofreceGarantia: true, categoriaId: 4, ubicacionId: 4, telefono: { codPais: '+54', codArea: '11', nroTelefono: '40001014' } },
    { id: 15, nombre: 'Roberto', apellido: 'Silva', fotoUrl: 'https://randomuser.me/api/portraits/men/18.jpg', matricula: 'MAT-1015', aniosExperiencia: 18, acercaDe: 'Instalaciones sanitarias, cloacales y pluviales', ofreceGarantia: true, categoriaId: 1, ubicacionId: 1, telefono: { codPais: '+54', codArea: '11', nroTelefono: '40001015' } },
    { id: 16, nombre: 'Gabriela', apellido: 'Castro', fotoUrl: 'https://randomuser.me/api/portraits/women/12.jpg', matricula: 'MAT-1016', aniosExperiencia: 8, acercaDe: 'Iluminación LED, automatización y urgencias eléctricas', ofreceGarantia: true, categoriaId: 2, ubicacionId: 5, telefono: { codPais: '+54', codArea: '11', nroTelefono: '40001016' } },
];

export class PrestadorRepository {
    private prestadores: IPrestadorEntidad[] = MOCK_PRESTADORES.map((p) => ({
        ...p,
        telefono: { ...p.telefono },
    }));

    findAll(): IPrestadorEntidad[] {
        return this.prestadores.map((p) => ({
            ...p,
            telefono: { ...p.telefono },
        }));
    }

    findById(id: number): IPrestadorEntidad | undefined {
        const encontrado = this.prestadores.find((p) => p.id === id);
        return encontrado
            ? { ...encontrado, telefono: { ...encontrado.telefono } }
            : undefined;
    }

    existsByCategoriaId(categoriaId: number): boolean {
        return this.prestadores.some((p) => p.categoriaId === categoriaId);
    }

    create(datos: Omit<IPrestadorEntidad, 'id'>): IPrestadorEntidad {
        const nuevoId =
            this.prestadores.reduce((max, p) => Math.max(max, p.id || 0), 0) +
            1;
        const fotoNormalizada =
            typeof datos.fotoUrl === 'string' && datos.fotoUrl.trim() !== ''
                ? datos.fotoUrl.trim()
                : undefined;

        const nuevoPrestador: IPrestadorEntidad = {
            id: nuevoId,
            nombre: datos.nombre,
            apellido: datos.apellido,
            fotoUrl: fotoNormalizada,
            matricula: datos.matricula,
            aniosExperiencia: datos.aniosExperiencia,
            acercaDe: datos.acercaDe,
            ofreceGarantia: datos.ofreceGarantia,
            categoriaId: datos.categoriaId,
            ubicacionId: datos.ubicacionId,
            telefono: { ...datos.telefono },
        };

        this.prestadores.push(nuevoPrestador);
        return { ...nuevoPrestador, telefono: { ...nuevoPrestador.telefono } };
    }

    update(
        id: number,
        datos: Partial<Omit<IPrestadorEntidad, 'id'>>
    ): IPrestadorEntidad | null {
        const index = this.prestadores.findIndex((p) => p.id === id);
        if (index === -1) return null;

        const actual = this.prestadores[index];
        const tieneCampoFoto = Object.prototype.hasOwnProperty.call(
            datos,
            'fotoUrl'
        );
        const fotoActualizada = tieneCampoFoto
            ? typeof datos.fotoUrl === 'string' && datos.fotoUrl.trim() !== ''
                ? datos.fotoUrl.trim()
                : undefined
            : actual.fotoUrl;

        const actualizado: IPrestadorEntidad = {
            id,
            nombre: datos.nombre ?? actual.nombre,
            apellido: datos.apellido ?? actual.apellido,
            fotoUrl: fotoActualizada,
            matricula: Object.prototype.hasOwnProperty.call(datos, 'matricula')
                ? datos.matricula
                : actual.matricula,
            aniosExperiencia: datos.aniosExperiencia ?? actual.aniosExperiencia,
            acercaDe: datos.acercaDe ?? actual.acercaDe,
            ofreceGarantia: datos.ofreceGarantia ?? actual.ofreceGarantia,
            categoriaId: datos.categoriaId ?? actual.categoriaId,
            ubicacionId: Object.prototype.hasOwnProperty.call(
                datos,
                'ubicacionId'
            )
                ? datos.ubicacionId
                : actual.ubicacionId,
            telefono: datos.telefono
                ? { ...datos.telefono }
                : { ...actual.telefono },
        };

        this.prestadores[index] = actualizado;
        return { ...actualizado, telefono: { ...actualizado.telefono } };
    }

    delete(id: number): boolean {
        const index = this.prestadores.findIndex((p) => p.id === id);
        if (index === -1) return false;

        this.prestadores.splice(index, 1);
        return true;
    }
}

interface IFilaPrestadorEnriquecida {
    id: number;
    nombre: string;
    apellido: string;
    foto_url: string | null;
    matricula: string | null;
    anios_experiencia: number;
    acerca_de: string;
    ofrece_garantia: boolean;
    categoria_id: number;
    ubicacion_id: number | null;
    telefono_cod_pais: string;
    telefono_cod_area: string;
    telefono_nro: string;
    categoria_nombre: string | null;
    provincia: string | null;
    localidad: string | null;
    codigo_postal: string | null;
    radio: number | null;
    rating_promedio: number | string | null;
}

function mapearEntidadPrisma(registro: Prestador): IPrestadorEntidad {
    return {
        id: registro.id,
        nombre: registro.nombre,
        apellido: registro.apellido,
        ...(registro.fotoUrl ? { fotoUrl: registro.fotoUrl } : {}),
        ...(registro.matricula ? { matricula: registro.matricula } : {}),
        aniosExperiencia: registro.aniosExperiencia,
        acercaDe: registro.acercaDe,
        ofreceGarantia: registro.ofreceGarantia,
        categoriaId: registro.categoriaId,
        ...(registro.ubicacionId !== null
            ? { ubicacionId: registro.ubicacionId }
            : {}),
        telefono: {
            codPais: registro.telefonoCodPais,
            codArea: registro.telefonoCodArea,
            nroTelefono: registro.telefonoNro,
        },
    };
}

function mapearFilaEnriquecida(fila: IFilaPrestadorEnriquecida): IPrestador {
    const ratingNum =
        fila.rating_promedio !== null && fila.rating_promedio !== undefined
            ? Number(fila.rating_promedio)
            : undefined;

    return {
        id: fila.id,
        nombre: fila.nombre,
        apellido: fila.apellido,
        ...(fila.foto_url ? { fotoUrl: fila.foto_url } : {}),
        ...(fila.matricula ? { matricula: fila.matricula } : {}),
        aniosExperiencia: Number(fila.anios_experiencia),
        acercaDe: fila.acerca_de,
        ofreceGarantia: Boolean(fila.ofrece_garantia),
        categoriaId: fila.categoria_id,
        ...(fila.ubicacion_id !== null
            ? { ubicacionId: fila.ubicacion_id }
            : {}),
        telefono: {
            codPais: fila.telefono_cod_pais,
            codArea: fila.telefono_cod_area,
            nroTelefono: fila.telefono_nro,
        },
        ...(fila.categoria_nombre
            ? { categoriaNombre: fila.categoria_nombre }
            : {}),
        ...(fila.provincia ? { provincia: fila.provincia } : {}),
        ...(fila.localidad ? { localidad: fila.localidad } : {}),
        ...(fila.codigo_postal ? { codigoPostal: fila.codigo_postal } : {}),
        ...(fila.radio !== null ? { radio: Number(fila.radio) } : {}),
        ...(ratingNum !== undefined && Number.isFinite(ratingNum)
            ? { ratingPromedio: ratingNum }
            : {}),
    };
}

/**
 * Repositorio de Prestadores respaldado por PostgreSQL mediante Prisma ORM.
 * Ejecuta JOINs con Categorías, Ubicaciones y agregación AVG(calificacion) de Reseñas,
 * además de filtros insensibles a tildes, matrícula, garantía, rating mínimo y paginado SQL.
 */
export class PrismaPrestadorRepository {
    constructor(
        private readonly db: PrismaClient | Prisma.TransactionClient = prismaDefault
    ) {}

    async listarPaginado(
        filtros: IFiltrosPrestador,
        categoriaIdResuelta?: number
    ): Promise<{ datos: IPrestador[]; total: number }> {
        const page = Math.max(1, filtros.page || 1);
        const limit = Math.max(1, filtros.limit || 10);
        const offset = (page - 1) * limit;
        const order = filtros.order === 'desc' ? 'DESC' : 'ASC';
        const sortBy = filtros.sortBy || 'nombre';

        const condiciones: Prisma.Sql[] = [Prisma.sql`1 = 1`];

        if (filtros.rubro && filtros.rubro.trim() !== '') {
            if (categoriaIdResuelta !== undefined) {
                condiciones.push(
                    Prisma.sql`p.categoria_id = ${categoriaIdResuelta}`
                );
            } else {
                const rubroNorm = normalizarSql(filtros.rubro);
                condiciones.push(
                    Prisma.sql`(
                        CAST(p.categoria_id AS TEXT) = ${rubroNorm}
                        OR lower(c.slug) = ${rubroNorm}
                        OR translate(lower(c.nombre), 'áéíóúäëïöü', 'aeiouaeiou') = ${rubroNorm}
                    )`
                );
            }
        }

        if (filtros.provincia && filtros.provincia.trim() !== '') {
            const provNorm = normalizarSql(filtros.provincia);
            condiciones.push(
                Prisma.sql`translate(lower(COALESCE(u.provincia, '')), 'áéíóúäëïöü', 'aeiouaeiou') = ${provNorm}`
            );
        }

        if (filtros.localidad && filtros.localidad.trim() !== '') {
            const locNorm = normalizarSql(filtros.localidad);
            condiciones.push(
                Prisma.sql`translate(lower(COALESCE(u.localidad, '')), 'áéíóúäëïöü', 'aeiouaeiou') = ${locNorm}`
            );
        }

        if (filtros.matriculado === true) {
            condiciones.push(
                Prisma.sql`(p.matricula IS NOT NULL AND btrim(p.matricula) <> '')`
            );
        } else if (filtros.matriculado === false) {
            condiciones.push(
                Prisma.sql`(p.matricula IS NULL OR btrim(p.matricula) = '')`
            );
        }

        if (filtros.garantia !== undefined) {
            condiciones.push(
                Prisma.sql`p.ofrece_garantia = ${Boolean(filtros.garantia)}`
            );
        }

        if (filtros.search && filtros.search.trim() !== '') {
            const patron = `%${normalizarSql(filtros.search)}%`;
            condiciones.push(
                Prisma.sql`(
                    translate(lower(p.nombre), 'áéíóúäëïöü', 'aeiouaeiou') LIKE ${patron}
                    OR translate(lower(p.apellido), 'áéíóúäëïöü', 'aeiouaeiou') LIKE ${patron}
                    OR translate(lower(p.nombre || ' ' || p.apellido), 'áéíóúäëïöü', 'aeiouaeiou') LIKE ${patron}
                    OR translate(lower(p.acerca_de), 'áéíóúäëïöü', 'aeiouaeiou') LIKE ${patron}
                    OR translate(lower(COALESCE(p.matricula, '')), 'áéíóúäëïöü', 'aeiouaeiou') LIKE ${patron}
                    OR translate(lower(c.nombre), 'áéíóúäëïöü', 'aeiouaeiou') LIKE ${patron}
                    OR translate(lower(COALESCE(u.localidad, '')), 'áéíóúäëïöü', 'aeiouaeiou') LIKE ${patron}
                )`
            );
        }

        const whereSql = Prisma.join(condiciones, ' AND ');

        const havingSql =
            filtros.ratingMin !== undefined &&
            Number.isFinite(filtros.ratingMin) &&
            filtros.ratingMin > 0
                ? Prisma.sql`HAVING COALESCE(ROUND(AVG(r.calificacion)::numeric, 1), 0) >= ${filtros.ratingMin}`
                : Prisma.empty;

        let orderBySql: Prisma.Sql;
        const dirRaw = Prisma.raw(order);
        if (sortBy === 'aniosExperiencia') {
            orderBySql = Prisma.sql`ORDER BY p.anios_experiencia ${dirRaw}, p.id ASC`;
        } else if (sortBy === 'ratingPromedio') {
            orderBySql =
                order === 'DESC'
                    ? Prisma.sql`ORDER BY rating_promedio DESC NULLS LAST, p.id ASC`
                    : Prisma.sql`ORDER BY rating_promedio ASC NULLS LAST, p.id ASC`;
        } else if (sortBy === 'apellido') {
            orderBySql = Prisma.sql`ORDER BY translate(lower(p.apellido), 'áéíóúäëïöü', 'aeiouaeiou') ${dirRaw}, p.id ASC`;
        } else if (sortBy === 'id') {
            orderBySql = Prisma.sql`ORDER BY p.id ${dirRaw}`;
        } else {
            orderBySql = Prisma.sql`ORDER BY translate(lower(p.nombre), 'áéíóúäëïöü', 'aeiouaeiou') ${dirRaw}, p.id ASC`;
        }

        const subconsultaBase = Prisma.sql`
            SELECT
                p.id,
                p.nombre,
                p.apellido,
                p.foto_url,
                p.matricula,
                p.anios_experiencia,
                p.acerca_de,
                p.ofrece_garantia,
                p.categoria_id,
                p.ubicacion_id,
                p.telefono_cod_pais,
                p.telefono_cod_area,
                p.telefono_nro,
                c.nombre AS categoria_nombre,
                u.provincia,
                u.localidad,
                u.codigo_postal,
                u.radio,
                ROUND(AVG(r.calificacion)::numeric, 1)::float8 AS rating_promedio
            FROM "prestadores" p
            INNER JOIN "categorias" c ON c.id = p.categoria_id
            LEFT JOIN "ubicaciones" u ON u.id = p.ubicacion_id
            LEFT JOIN "resenas" r ON r.prestador_id = p.id
            WHERE ${whereSql}
            GROUP BY p.id, c.id, u.id
            ${havingSql}
        `;

        const [conteoFilas, filas] = await Promise.all([
            this.db.$queryRaw<{ total: number }[]>(Prisma.sql`
                SELECT COUNT(*)::int AS total
                FROM (${subconsultaBase}) AS resultados_filtrados
            `),
            this.db.$queryRaw<IFilaPrestadorEnriquecida[]>(Prisma.sql`
                ${subconsultaBase}
                ${orderBySql}
                LIMIT ${limit}
                OFFSET ${offset}
            `),
        ]);

        return {
            datos: filas.map(mapearFilaEnriquecida),
            total: conteoFilas[0]?.total ?? 0,
        };
    }

    async findByIdEnriquecido(id: number): Promise<IPrestador | undefined> {
        const filas = await this.db.$queryRaw<IFilaPrestadorEnriquecida[]>(
            Prisma.sql`
                SELECT
                    p.id,
                    p.nombre,
                    p.apellido,
                    p.foto_url,
                    p.matricula,
                    p.anios_experiencia,
                    p.acerca_de,
                    p.ofrece_garantia,
                    p.categoria_id,
                    p.ubicacion_id,
                    p.telefono_cod_pais,
                    p.telefono_cod_area,
                    p.telefono_nro,
                    c.nombre AS categoria_nombre,
                    u.provincia,
                    u.localidad,
                    u.codigo_postal,
                    u.radio,
                    ROUND(AVG(r.calificacion)::numeric, 1)::float8 AS rating_promedio
                FROM "prestadores" p
                INNER JOIN "categorias" c ON c.id = p.categoria_id
                LEFT JOIN "ubicaciones" u ON u.id = p.ubicacion_id
                LEFT JOIN "resenas" r ON r.prestador_id = p.id
                WHERE p.id = ${id}
                GROUP BY p.id, c.id, u.id
                LIMIT 1
            `
        );

        return filas[0] ? mapearFilaEnriquecida(filas[0]) : undefined;
    }

    async findById(id: number): Promise<IPrestadorEntidad | undefined> {
        const encontrado = await this.db.prestador.findUnique({
            where: { id },
        });
        return encontrado ? mapearEntidadPrisma(encontrado) : undefined;
    }

    async existsByCategoriaId(categoriaId: number): Promise<boolean> {
        const cantidad = await this.db.prestador.count({
            where: { categoriaId },
        });
        return cantidad > 0;
    }

    async create(
        datos: Omit<IPrestadorEntidad, 'id'>
    ): Promise<IPrestadorEntidad> {
        const fotoNormalizada =
            typeof datos.fotoUrl === 'string' && datos.fotoUrl.trim() !== ''
                ? datos.fotoUrl.trim()
                : null;
        const matriculaNormalizada =
            typeof datos.matricula === 'string' && datos.matricula.trim() !== ''
                ? datos.matricula.trim()
                : null;

        const creado = await this.db.prestador.create({
            data: {
                nombre: datos.nombre,
                apellido: datos.apellido,
                fotoUrl: fotoNormalizada,
                matricula: matriculaNormalizada,
                aniosExperiencia: datos.aniosExperiencia,
                acercaDe: datos.acercaDe,
                ofreceGarantia: datos.ofreceGarantia,
                categoriaId: datos.categoriaId,
                ubicacionId: datos.ubicacionId ?? null,
                telefonoCodPais: datos.telefono.codPais,
                telefonoCodArea: datos.telefono.codArea,
                telefonoNro: datos.telefono.nroTelefono,
            },
        });

        return mapearEntidadPrisma(creado);
    }

    async update(
        id: number,
        datos: Partial<Omit<IPrestadorEntidad, 'id'>>
    ): Promise<IPrestadorEntidad | null> {
        const actual = await this.db.prestador.findUnique({
            where: { id },
        });
        if (!actual) return null;

        const tieneCampoFoto = Object.prototype.hasOwnProperty.call(
            datos,
            'fotoUrl'
        );
        const tieneCampoMatricula = Object.prototype.hasOwnProperty.call(
            datos,
            'matricula'
        );
        const tieneCampoUbicacion = Object.prototype.hasOwnProperty.call(
            datos,
            'ubicacionId'
        );

        const actualizado = await this.db.prestador.update({
            where: { id },
            data: {
                ...(datos.nombre !== undefined ? { nombre: datos.nombre } : {}),
                ...(datos.apellido !== undefined
                    ? { apellido: datos.apellido }
                    : {}),
                ...(tieneCampoFoto
                    ? {
                          fotoUrl:
                              typeof datos.fotoUrl === 'string' &&
                              datos.fotoUrl.trim() !== ''
                                  ? datos.fotoUrl.trim()
                                  : null,
                      }
                    : {}),
                ...(tieneCampoMatricula
                    ? {
                          matricula:
                              typeof datos.matricula === 'string' &&
                              datos.matricula.trim() !== ''
                                  ? datos.matricula.trim()
                                  : null,
                      }
                    : {}),
                ...(datos.aniosExperiencia !== undefined
                    ? { aniosExperiencia: datos.aniosExperiencia }
                    : {}),
                ...(datos.acercaDe !== undefined
                    ? { acercaDe: datos.acercaDe }
                    : {}),
                ...(datos.ofreceGarantia !== undefined
                    ? { ofreceGarantia: datos.ofreceGarantia }
                    : {}),
                ...(datos.categoriaId !== undefined
                    ? { categoriaId: datos.categoriaId }
                    : {}),
                ...(tieneCampoUbicacion
                    ? { ubicacionId: datos.ubicacionId ?? null }
                    : {}),
                ...(datos.telefono
                    ? {
                          telefonoCodPais: datos.telefono.codPais,
                          telefonoCodArea: datos.telefono.codArea,
                          telefonoNro: datos.telefono.nroTelefono,
                      }
                    : {}),
            },
        });

        return mapearEntidadPrisma(actualizado);
    }

    async delete(id: number): Promise<boolean> {
        const actual = await this.db.prestador.findUnique({
            where: { id },
        });
        if (!actual) return false;

        await this.db.prestador.delete({
            where: { id },
        });
        return true;
    }
}

export const prestadorRepositorySingleton = new PrestadorRepository();
export const prestadorPostgresRepositorySingleton =
    new PrismaPrestadorRepository();
