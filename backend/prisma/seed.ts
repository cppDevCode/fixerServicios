import { PrismaClient, RolUsuario } from '@prisma/client';
import { UBICACIONES_INICIALES } from '../src/repository/ubicacion.repository';
import { resenasMock } from '../src/repository/resena.mock';
import { usuariosMock } from '../src/repository/usuario.repository';

const prisma = new PrismaClient();

const CATEGORIAS_SEMILLA = [
    { id: 1, slug: 'plomeria', nombre: 'Plomería' },
    { id: 2, slug: 'electricidad', nombre: 'Electricidad' },
    { id: 3, slug: 'gasista', nombre: 'Gasista' },
    { id: 4, slug: 'pintura', nombre: 'Pintura' },
    { id: 5, slug: 'carpinteria', nombre: 'Carpintería' },
    { id: 6, slug: 'albanileria', nombre: 'Albañilería' },
    { id: 7, slug: 'jardineria', nombre: 'Jardinería' },
    { id: 8, slug: 'cerrajeria', nombre: 'Cerrajería' },
    { id: 9, slug: 'refrigeracion', nombre: 'Refrigeración' },
];

const PRESTADORES_SEMILLA = [
    { id: 1, nombre: 'Carlos', apellido: 'Gómez', fotoUrl: 'https://randomuser.me/api/portraits/men/32.jpg', matricula: 'MAT-1001', aniosExperiencia: 10, acercaDe: 'Especialista en cañerías y filtraciones urgentes', ofreceGarantia: true, categoriaId: 1, ubicacionId: 1, telefonoCodPais: '+54', telefonoCodArea: '11', telefonoNro: '40001001' },
    { id: 2, nombre: 'Lucía', apellido: 'Fernández', fotoUrl: 'https://randomuser.me/api/portraits/women/44.jpg', matricula: 'MAT-1002', aniosExperiencia: 6, acercaDe: 'Instalaciones eléctricas domiciliarias e industriales', ofreceGarantia: true, categoriaId: 2, ubicacionId: 2, telefonoCodPais: '+54', telefonoCodArea: '11', telefonoNro: '40001002' },
    { id: 3, nombre: 'Martín', apellido: 'Rodríguez', fotoUrl: 'https://randomuser.me/api/portraits/men/45.jpg', matricula: 'MAT-1003', aniosExperiencia: 12, acercaDe: 'Gasista matriculado, planos e instalaciones', ofreceGarantia: true, categoriaId: 3, ubicacionId: 3, telefonoCodPais: '+54', telefonoCodArea: '11', telefonoNro: '40001003' },
    { id: 4, nombre: 'Ana', apellido: 'López', fotoUrl: null, matricula: null, aniosExperiencia: 4, acercaDe: 'Pintura interior, exterior y revestimientos plásticos', ofreceGarantia: false, categoriaId: 4, ubicacionId: 1, telefonoCodPais: '+54', telefonoCodArea: '11', telefonoNro: '40001004' },
    { id: 5, nombre: 'Jorge', apellido: 'Martínez', fotoUrl: 'https://randomuser.me/api/portraits/men/52.jpg', matricula: 'MAT-1005', aniosExperiencia: 15, acercaDe: 'Plomería integral, termotanques y bombas presurizadoras', ofreceGarantia: true, categoriaId: 1, ubicacionId: 4, telefonoCodPais: '+54', telefonoCodArea: '11', telefonoNro: '40001005' },
    { id: 6, nombre: 'Sofía', apellido: 'Pérez', fotoUrl: 'https://randomuser.me/api/portraits/women/68.jpg', matricula: null, aniosExperiencia: 8, acercaDe: 'Muebles a medida y restauración en madera', ofreceGarantia: true, categoriaId: 5, ubicacionId: 5, telefonoCodPais: '+54', telefonoCodArea: '11', telefonoNro: '40001006' },
    { id: 7, nombre: 'Diego', apellido: 'Sánchez', fotoUrl: 'https://randomuser.me/api/portraits/men/22.jpg', matricula: 'MAT-1007', aniosExperiencia: 5, acercaDe: 'Destapaciones y reparación de pérdidas de agua', ofreceGarantia: true, categoriaId: 1, ubicacionId: 6, telefonoCodPais: '+54', telefonoCodArea: '11', telefonoNro: '40001007' },
    { id: 8, nombre: 'Valentina', apellido: 'Romero', fotoUrl: 'https://randomuser.me/api/portraits/women/33.jpg', matricula: 'MAT-1008', aniosExperiencia: 9, acercaDe: 'Tableros eléctricos, disyuntores y cableado completo', ofreceGarantia: true, categoriaId: 2, ubicacionId: 3, telefonoCodPais: '+54', telefonoCodArea: '11', telefonoNro: '40001008' },
    { id: 9, nombre: 'Miguel', apellido: 'Torres', fotoUrl: 'https://randomuser.me/api/portraits/men/61.jpg', matricula: null, aniosExperiencia: 20, acercaDe: 'Albañilería general, refacciones y techos', ofreceGarantia: true, categoriaId: 6, ubicacionId: 4, telefonoCodPais: '+54', telefonoCodArea: '11', telefonoNro: '40001009' },
    { id: 10, nombre: 'Camila', apellido: 'Díaz', fotoUrl: null, matricula: null, aniosExperiencia: 3, acercaDe: 'Mantenimiento de jardines, poda y riego automático', ofreceGarantia: false, categoriaId: 7, ubicacionId: 1, telefonoCodPais: '+54', telefonoCodArea: '11', telefonoNro: '40001010' },
    { id: 11, nombre: 'Ricardo', apellido: 'Ruiz', fotoUrl: 'https://randomuser.me/api/portraits/men/75.jpg', matricula: 'MAT-1011', aniosExperiencia: 11, acercaDe: 'Cerrajería 24hs, apertura de puertas y cambio de combinación', ofreceGarantia: true, categoriaId: 8, ubicacionId: 5, telefonoCodPais: '+54', telefonoCodArea: '11', telefonoNro: '40001011' },
    { id: 12, nombre: 'Paula', apellido: 'Flores', fotoUrl: 'https://randomuser.me/api/portraits/women/26.jpg', matricula: 'MAT-1012', aniosExperiencia: 7, acercaDe: 'Instalación y service de aire acondicionado split', ofreceGarantia: true, categoriaId: 9, ubicacionId: 2, telefonoCodPais: '+54', telefonoCodArea: '11', telefonoNro: '40001012' },
    { id: 13, nombre: 'Fernando', apellido: 'Acosta', fotoUrl: 'https://randomuser.me/api/portraits/men/83.jpg', matricula: 'MAT-1013', aniosExperiencia: 14, acercaDe: 'Plomero y gasista, remodelación de baños y cocinas', ofreceGarantia: true, categoriaId: 1, ubicacionId: 3, telefonoCodPais: '+54', telefonoCodArea: '11', telefonoNro: '40001013' },
    { id: 14, nombre: 'Elena', apellido: 'Morales', fotoUrl: 'https://randomuser.me/api/portraits/women/55.jpg', matricula: null, aniosExperiencia: 6, acercaDe: 'Impermeabilización de terrazas y pintura de frentes', ofreceGarantia: true, categoriaId: 4, ubicacionId: 4, telefonoCodPais: '+54', telefonoCodArea: '11', telefonoNro: '40001014' },
    { id: 15, nombre: 'Roberto', apellido: 'Silva', fotoUrl: 'https://randomuser.me/api/portraits/men/18.jpg', matricula: 'MAT-1015', aniosExperiencia: 18, acercaDe: 'Instalaciones sanitarias, cloacales y pluviales', ofreceGarantia: true, categoriaId: 1, ubicacionId: 1, telefonoCodPais: '+54', telefonoCodArea: '11', telefonoNro: '40001015' },
    { id: 16, nombre: 'Gabriela', apellido: 'Castro', fotoUrl: 'https://randomuser.me/api/portraits/women/12.jpg', matricula: 'MAT-1016', aniosExperiencia: 8, acercaDe: 'Iluminación LED, automatización y urgencias eléctricas', ofreceGarantia: true, categoriaId: 2, ubicacionId: 5, telefonoCodPais: '+54', telefonoCodArea: '11', telefonoNro: '40001016' },
];

const TABLAS_SECUENCIA = [
    'ubicaciones',
    'categorias',
    'prestadores',
    'usuarios',
    'resenas',
    'tokens_seguridad',
] as const;

async function sincronizarSecuenciasSerial(): Promise<void> {
    for (const tabla of TABLAS_SECUENCIA) {
        await prisma.$executeRawUnsafe(
            `SELECT setval(pg_get_serial_sequence('"${tabla}"', 'id'), COALESCE((SELECT MAX(id) FROM "${tabla}"), 0) + 1, false);`
        );
    }
}

export async function ejecutarSeed(opciones?: {
    soloSiVacia?: boolean;
}): Promise<boolean> {
    if (opciones?.soloSiVacia) {
        const existentes = await prisma.categoria.count();
        if (existentes > 0) {
            return false;
        }
    }

    for (const ubicacion of UBICACIONES_INICIALES) {
        await prisma.ubicacion.upsert({
            where: { id: ubicacion.id },
            update: {
                pais: ubicacion.pais,
                provincia: ubicacion.provincia,
                localidad: ubicacion.localidad,
                codigoPostal: ubicacion.codigoPostal,
                radio: ubicacion.radio,
            },
            create: {
                id: ubicacion.id,
                pais: ubicacion.pais,
                provincia: ubicacion.provincia,
                localidad: ubicacion.localidad,
                codigoPostal: ubicacion.codigoPostal,
                radio: ubicacion.radio,
            },
        });
    }

    for (const categoria of CATEGORIAS_SEMILLA) {
        await prisma.categoria.upsert({
            where: { id: categoria.id },
            update: {
                slug: categoria.slug,
                nombre: categoria.nombre,
            },
            create: categoria,
        });
    }

    for (const prestador of PRESTADORES_SEMILLA) {
        await prisma.prestador.upsert({
            where: { id: prestador.id },
            update: prestador,
            create: prestador,
        });
    }

    for (const usuario of usuariosMock) {
        await prisma.usuario.upsert({
            where: { id: usuario.id },
            update: {
                nombre: usuario.nombre,
                apellido: usuario.apellido,
                email: usuario.email,
                passwordHash: usuario.passwordHash,
                rol: usuario.rol as RolUsuario,
                emailVerificado: true,
                prestadorId: usuario.prestadorId ?? null,
                ubicacionId: usuario.ubicacionId ?? null,
                preguntaSecreta: usuario.preguntaSecreta ?? null,
                respuestaSecretaHash: usuario.respuestaSecretaHash ?? null,
            },
            create: {
                id: usuario.id,
                nombre: usuario.nombre,
                apellido: usuario.apellido,
                email: usuario.email,
                passwordHash: usuario.passwordHash,
                rol: usuario.rol as RolUsuario,
                emailVerificado: true,
                prestadorId: usuario.prestadorId ?? null,
                ubicacionId: usuario.ubicacionId ?? null,
                preguntaSecreta: usuario.preguntaSecreta ?? null,
                respuestaSecretaHash: usuario.respuestaSecretaHash ?? null,
                debeCambiarPassword: Boolean(usuario.debeCambiarPassword),
                createdAt: new Date(usuario.createdAt),
            },
        });
    }

    for (const resena of resenasMock) {
        await prisma.resena.upsert({
            where: { id: resena.id },
            update: {
                prestadorId: resena.prestadorId,
                usuarioId: resena.usuarioId,
                calificacion: resena.calificacion,
                comentario: resena.comentario,
            },
            create: {
                id: resena.id,
                prestadorId: resena.prestadorId,
                usuarioId: resena.usuarioId,
                calificacion: resena.calificacion,
                comentario: resena.comentario,
                createdAt: new Date(resena.createdAt),
            },
        });
    }

    await sincronizarSecuenciasSerial();
    return true;
}

async function main(): Promise<void> {
    const soloSiVacia = process.argv.includes('--if-empty');
    if (soloSiVacia) {
        const ejecutado = await ejecutarSeed({ soloSiVacia: true });
        if (ejecutado) {
            console.info(
                '[Seed] Base de datos inicializada automáticamente con datos semilla 3FN.'
            );
        } else {
            console.info(
                '[Seed] La base de datos ya contiene registros; se conserva el estado persistido.'
            );
        }
        return;
    }

    console.info('[Seed] Poblando base de datos PostgreSQL con datos iniciales 3FN...');
    await ejecutarSeed();
    console.info('[Seed] Base de datos poblada y secuencias sincronizadas correctamente.');
}

const esEjecucionDirecta = Boolean(
    process.argv[1]?.replace(/\\/g, '/').endsWith('prisma/seed.ts')
);

if (esEjecucionDirecta) {
    main()
        .catch((error) => {
            console.error('[Seed] Error al poblar la base de datos:', error);
            process.exit(1);
        })
        .finally(async () => {
            await prisma.$disconnect();
        });
}
