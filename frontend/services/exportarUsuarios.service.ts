import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
    EstadoUsuario,
    IUsuario,
    RolUsuario,
} from '../interfaces/usuario.interface';
import {
    obtenerUsuarioActual,
    type IUsuarioSesion,
} from './sesion.service';
import {
    derivarEstadoUsuario,
    ETIQUETAS_ESTADO_USUARIO,
    obtenerUsuariosPaginados,
} from './usuarios.service';

export const NOMBRE_ARCHIVO_PDF_USUARIOS = 'Padron_Usuarios.pdf';
export const TITULO_PDF_USUARIOS = 'Fixer Servicios - Padrón de Usuarios';

export const COLUMNAS_EXPORTACION_USUARIOS = [
    'ID',
    'Nombre',
    'Apellido',
    'Email',
    'Rol',
    'Estado',
    'Ubicación ID',
] as const;

export interface IFiltrosExportacionUsuarios {
    search?: string;
    rol?: RolUsuario | '';
    estado?: EstadoUsuario | '';
}

export interface IOpcionesPdfUsuarios {
    filtros?: IFiltrosExportacionUsuarios;
    fecha?: Date;
    crearDocumento?: () => jsPDF;
}

export interface IResultadoExportacionPdfUsuarios {
    documento: jsPDF;
    totalRegistros: number;
    nombreArchivo: string;
}

export function formatearFechaReporteUsuarios(
    fecha: Date = new Date()
): string {
    return fecha.toLocaleString('es-AR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
}

export function formatearFiltrosAplicadosPdf(
    filtros: IFiltrosExportacionUsuarios = {}
): string {
    const partes: string[] = [];
    const busqueda = filtros.search?.trim();

    if (busqueda) {
        partes.push(`Búsqueda: "${busqueda}"`);
    }
    if (filtros.rol) {
        partes.push(`Rol: ${filtros.rol}`);
    }
    if (filtros.estado) {
        partes.push(`Estado: ${ETIQUETAS_ESTADO_USUARIO[filtros.estado]}`);
    }

    return partes.length > 0
        ? partes.join(' | ')
        : 'Sin filtros aplicados (todos los usuarios)';
}

export function mapearFilaUsuarioExportacion(usuario: IUsuario): string[] {
    return [
        String(usuario.id),
        usuario.nombre,
        usuario.apellido,
        usuario.email,
        usuario.rol,
        ETIQUETAS_ESTADO_USUARIO[derivarEstadoUsuario(usuario)],
        usuario.ubicacionId ? String(usuario.ubicacionId) : '-',
    ];
}

export function generarDocumentoPdfUsuarios(
    usuarios: IUsuario[],
    opciones: IOpcionesPdfUsuarios = {}
): jsPDF {
    const documento = opciones.crearDocumento
        ? opciones.crearDocumento()
        : new jsPDF({ orientation: 'landscape' });
    const fechaTexto = formatearFechaReporteUsuarios(opciones.fecha);
    const filtrosTexto = formatearFiltrosAplicadosPdf(opciones.filtros);

    documento.setFontSize(18);
    documento.setTextColor(40, 96, 136);
    documento.text(TITULO_PDF_USUARIOS, 14, 18);

    documento.setFontSize(10);
    documento.setTextColor(36, 52, 71);
    documento.text(`Fecha de emisión: ${fechaTexto}`, 14, 27);

    const anchoDisponible = documento.internal.pageSize.getWidth() - 28;
    const lineasFiltros = documento.splitTextToSize(
        `Filtros aplicados: ${filtrosTexto}`,
        anchoDisponible
    ) as string[];
    documento.text(lineasFiltros, 14, 33);

    const yTotal = 33 + lineasFiltros.length * 5 + 2;
    documento.text(`Total de usuarios exportados: ${usuarios.length}`, 14, yTotal);

    autoTable(documento, {
        startY: yTotal + 6,
        head: [[...COLUMNAS_EXPORTACION_USUARIOS]],
        body: usuarios.map(mapearFilaUsuarioExportacion),
        theme: 'grid',
        styles: {
            fontSize: 9,
            cellPadding: 3,
            overflow: 'linebreak',
        },
        headStyles: {
            fillColor: [40, 96, 136],
            textColor: [255, 255, 255],
        },
        margin: {
            left: 14,
            right: 14,
            bottom: 20,
        },
        didDrawPage: () => {
            const pagina = documento.getCurrentPageInfo().pageNumber;
            const alto = documento.internal.pageSize.getHeight();

            documento.setFontSize(9);
            documento.setTextColor(100, 116, 139);
            documento.text(`Página ${pagina}`, 14, alto - 10);
        },
    });

    return documento;
}

export async function exportarUsuariosPdfDesdeBackend(
    filtros: IFiltrosExportacionUsuarios = {},
    opciones?: {
        usuarioActual?: IUsuarioSesion | null;
        totalEstimado?: number;
        fecha?: Date;
        baseUrl?: string;
        descargar?: boolean;
        crearDocumento?: () => jsPDF;
        guardarArchivo?: (documento: jsPDF, nombreArchivo: string) => void;
    }
): Promise<IResultadoExportacionPdfUsuarios> {
    const usuarioActual =
        opciones?.usuarioActual !== undefined
            ? opciones.usuarioActual
            : obtenerUsuarioActual();
    const baseUrl = opciones?.baseUrl ?? '/api/v1';
    const limiteInicial = Math.max(opciones?.totalEstimado ?? 0, 1000);

    const primera = await obtenerUsuariosPaginados(
        {
            page: 1,
            limit: limiteInicial,
            search: filtros.search,
            rol: filtros.rol,
            estado: filtros.estado,
        },
        usuarioActual,
        undefined,
        baseUrl
    );

    if (
        !primera.ok ||
        primera.body.code !== 200 ||
        !Array.isArray(primera.body.data)
    ) {
        throw new Error(
            primera.body.msg || 'No se pudieron obtener los usuarios para exportar a PDF.'
        );
    }

    let todos = primera.body.data;
    const totalReal = primera.body.meta?.total ?? todos.length;

    if (totalReal > todos.length) {
        const completa = await obtenerUsuariosPaginados(
            {
                page: 1,
                limit: totalReal,
                search: filtros.search,
                rol: filtros.rol,
                estado: filtros.estado,
            },
            usuarioActual,
            undefined,
            baseUrl
        );

        if (
            !completa.ok ||
            completa.body.code !== 200 ||
            !Array.isArray(completa.body.data)
        ) {
            throw new Error(
                completa.body.msg ||
                    'No se pudieron obtener todos los usuarios para exportar a PDF.'
            );
        }

        todos = completa.body.data;
    }

    if (todos.length === 0) {
        throw new Error(
            'No hay usuarios que coincidan con los filtros aplicados para exportar.'
        );
    }

    const documento = generarDocumentoPdfUsuarios(todos, {
        filtros,
        fecha: opciones?.fecha,
        crearDocumento: opciones?.crearDocumento,
    });

    if (opciones?.descargar !== false) {
        if (opciones?.guardarArchivo) {
            opciones.guardarArchivo(documento, NOMBRE_ARCHIVO_PDF_USUARIOS);
        } else {
            documento.save(NOMBRE_ARCHIVO_PDF_USUARIOS);
        }
    }

    return {
        documento,
        totalRegistros: todos.length,
        nombreArchivo: NOMBRE_ARCHIVO_PDF_USUARIOS,
    };
}
