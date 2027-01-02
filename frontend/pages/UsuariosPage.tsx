import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { useDebounce } from '../hooks/useDebounce';
import type {
    EstadoUsuario,
    IUsuario,
    RolUsuario,
} from '../interfaces/usuario.interface';
import {
    EVENTO_CAMBIO_SESION,
    obtenerUsuarioActual,
    puedeAdministrarUsuarios,
    type IUsuarioSesion,
} from '../services/sesion.service';
import {
    derivarEstadoUsuario,
    ETIQUETAS_ESTADO_USUARIO,
    obtenerUsuariosPaginados,
} from '../services/usuarios.service';
import { exportarUsuariosPdfDesdeBackend } from '../services/exportarUsuarios.service';

export const UsuariosPage = () => {
    const [usuarioActual, setUsuarioActual] = useState<IUsuarioSesion | null>(
        () => obtenerUsuarioActual()
    );
    const esAdministrador = puedeAdministrarUsuarios(usuarioActual);

    const [usuarios, setUsuarios] = useState<IUsuario[]>([]);
    const [search, setSearch] = useState('');
    const [rol, setRol] = useState<RolUsuario | ''>('');
    const [estado, setEstado] = useState<EstadoUsuario | ''>('');
    const [page, setPage] = useState(1);
    const [totalPages, setTotalPages] = useState(1);
    const [totalItems, setTotalItems] = useState(0);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [exportandoFormato, setExportandoFormato] = useState<
        'xlsx' | 'pdf' | null
    >(null);
    const [errorExportacion, setErrorExportacion] = useState<string | null>(
        null
    );
    const exportando = exportandoFormato !== null;

    const searchDebounced = useDebounce(search, 300);
    const solicitudIdRef = useRef(0);

    useEffect(() => {
        const actualizarSesion = () => {
            setUsuarioActual(obtenerUsuarioActual());
        };
        window.addEventListener(EVENTO_CAMBIO_SESION, actualizarSesion);
        return () =>
            window.removeEventListener(EVENTO_CAMBIO_SESION, actualizarSesion);
    }, []);

    useEffect(() => {
        if (!esAdministrador) {
            setLoading(false);
            return;
        }

        const solicitudActual = ++solicitudIdRef.current;
        const controller = new AbortController();

        const fetchUsuarios = async () => {
            setLoading(true);
            setError(null);
            try {
                const { ok, body } = await obtenerUsuariosPaginados(
                    {
                        page,
                        limit: 5,
                        search: searchDebounced,
                        rol,
                        estado,
                    },
                    usuarioActual,
                    controller.signal
                );

                if (solicitudActual !== solicitudIdRef.current) {
                    return;
                }

                if (ok && body.code === 200 && Array.isArray(body.data)) {
                    setUsuarios(body.data);
                    setTotalPages(body.meta?.totalPages ?? 1);
                    setTotalItems(body.meta?.total ?? body.data.length);
                } else {
                    setError(body.msg || 'Error al cargar los usuarios');
                }
            } catch (err) {
                if (
                    controller.signal.aborted ||
                    solicitudActual !== solicitudIdRef.current
                ) {
                    return;
                }
                if (err instanceof DOMException && err.name === 'AbortError') {
                    return;
                }
                setError('No se pudo conectar con el servidor.');
            } finally {
                if (solicitudActual === solicitudIdRef.current) {
                    setLoading(false);
                }
            }
        };

        void fetchUsuarios();

        return () => {
            controller.abort();
        };
    }, [page, searchDebounced, rol, estado, esAdministrador, usuarioActual]);

    if (!esAdministrador) {
        return (
            <div
                className="usuarios-container"
                data-testid="acceso-denegado-usuarios"
            >
                <div className="usuarios-header">
                    <h2>Acceso Restringido</h2>
                    <p>
                        Solo los usuarios con rol <strong>ADMIN</strong> pueden
                        administrar el padrón general de usuarios.
                    </p>
                    <p style={{ marginTop: '12px' }}>
                        <Link to="/prestadores/catalogo" className="usuario-link">
                            ← Ir al Catálogo de Profesionales
                        </Link>
                    </p>
                </div>
            </div>
        );
    }

    const handleSearch = (e: React.ChangeEvent<HTMLInputElement>) => {
        setSearch(e.target.value);
        setPage(1);
        setErrorExportacion(null);
    };

    const handleRolChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        setRol(e.target.value as RolUsuario | '');
        setPage(1);
        setErrorExportacion(null);
    };

    const handleEstadoChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        setEstado(e.target.value as EstadoUsuario | '');
        setPage(1);
        setErrorExportacion(null);
    };

    const handleExport = async () => {
        if (exportando) return;

        setExportandoFormato('xlsx');
        setErrorExportacion(null);

        try {
            const { ok, body } = await obtenerUsuariosPaginados(
                {
                    page: 1,
                    limit: Math.max(totalItems, 1),
                    search: searchDebounced,
                    rol,
                    estado,
                },
                usuarioActual
            );

            if (!ok || body.code !== 200 || !Array.isArray(body.data)) {
                throw new Error(body.msg || 'Error al exportar los usuarios');
            }

            const datos = body.data.map((u: IUsuario) => ({
                ID: u.id,
                Nombre: u.nombre,
                Apellido: u.apellido,
                Email: u.email,
                Rol: u.rol,
                Estado: ETIQUETAS_ESTADO_USUARIO[derivarEstadoUsuario(u)],
                'Ubicación ID': u.ubicacionId || '-',
            }));

            const worksheet = XLSX.utils.json_to_sheet(datos);
            const workbook = XLSX.utils.book_new();

            XLSX.utils.book_append_sheet(workbook, worksheet, 'Usuarios');

            XLSX.writeFile(workbook, 'Padron_Usuarios.xlsx');
        } catch (err) {
            setErrorExportacion(
                err instanceof Error
                    ? err.message
                    : 'No se pudo exportar el padrón de usuarios.'
            );
        } finally {
            setExportandoFormato(null);
        }
    };

    const handleExportPdf = async () => {
        if (exportando) return;

        setExportandoFormato('pdf');
        setErrorExportacion(null);

        try {
            await exportarUsuariosPdfDesdeBackend(
                {
                    search: searchDebounced,
                    rol,
                    estado,
                },
                {
                    usuarioActual,
                    totalEstimado: totalItems,
                }
            );
        } catch (err) {
            setErrorExportacion(
                err instanceof Error
                    ? err.message
                    : 'No se pudo exportar el padrón de usuarios a PDF.'
            );
        } finally {
            setExportandoFormato(null);
        }
    };

    return (
        <div className="usuarios-container">
            <div className="usuarios-header">
                <h2>Gestión de Usuarios</h2>
                <p>Administrá los usuarios registrados en la plataforma.</p>
            </div>

            <div className="search-bar-flex">
                <div className="usuarios-filtros">
                    <input
                        type="text"
                        placeholder="Buscar por nombre, apellido o email..."
                        value={search}
                        onChange={handleSearch}
                        className="search-input"
                        aria-label="Buscar usuarios"
                    />
                    <select
                        value={rol}
                        onChange={handleRolChange}
                        className="filter-select"
                        aria-label="Filtrar por rol"
                    >
                        <option value="">Todos los roles</option>
                        <option value="ADMIN">ADMIN</option>
                        <option value="PRESTADOR">PRESTADOR</option>
                        <option value="USUARIO">USUARIO</option>
                    </select>
                    <select
                        value={estado}
                        onChange={handleEstadoChange}
                        className="filter-select"
                        aria-label="Filtrar por estado"
                    >
                        <option value="">Todos los estados</option>
                        <option value="VERIFICADO">Verificado</option>
                        <option value="SIN_VERIFICAR">Sin verificar</option>
                        <option value="BLOQUEADO">Bloqueado</option>
                    </select>
                </div>
                <div className="usuarios-export-acciones">
                    <button
                        type="button"
                        onClick={handleExport}
                        className="btn-export"
                        disabled={
                            exportando || loading || search !== searchDebounced
                        }
                    >
                        {exportandoFormato === 'xlsx'
                            ? 'Exportando...'
                            : '📥 Exportar a Excel'}
                    </button>
                    <button
                        type="button"
                        onClick={handleExportPdf}
                        className="btn-export btn-export--pdf"
                        disabled={
                            exportando || loading || search !== searchDebounced
                        }
                    >
                        {exportandoFormato === 'pdf'
                            ? 'Exportando PDF...'
                            : '📄 Exportar a PDF'}
                    </button>
                </div>
            </div>
            {errorExportacion && (
                <div
                    className="error-state usuarios-export-aviso"
                    role="alert"
                >
                    {errorExportacion}
                </div>
            )}

            {loading ? (
                <div className="loading-state">Cargando usuarios...</div>
            ) : error ? (
                <div className="error-state">{error}</div>
            ) : (
                <div className="table-container">
                    <table className="usuarios-table">
                        <thead>
                            <tr>
                                <th>ID</th>
                                <th>Nombre Completo</th>
                                <th>Email</th>
                                <th>Rol</th>
                                <th>Estado</th>
                                <th>Ubicación ID</th>
                                <th className="usuarios-col-acciones">
                                    Acciones
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            {usuarios.length === 0 ? (
                                <tr>
                                    <td
                                        colSpan={7}
                                        style={{
                                            textAlign: 'center',
                                            padding: '2rem',
                                        }}
                                    >
                                        No se encontraron usuarios.
                                    </td>
                                </tr>
                            ) : (
                                usuarios.map((user) => {
                                    const estadoUsuario =
                                        derivarEstadoUsuario(user);
                                    return (
                                        <tr key={user.id}>
                                            <td>
                                                <Link
                                                    to={`/usuarios/${user.id}`}
                                                    className="usuario-link"
                                                >
                                                    {user.id}
                                                </Link>
                                            </td>
                                            <td>
                                                {user.nombre} {user.apellido}
                                            </td>
                                            <td>{user.email}</td>
                                            <td>
                                                <span
                                                    className={`badge badge-${user.rol.toLowerCase()}`}
                                                >
                                                    {user.rol}
                                                </span>
                                            </td>
                                            <td>
                                                <span
                                                    className={`badge badge-${estadoUsuario.toLowerCase()}`}
                                                >
                                                    {
                                                        ETIQUETAS_ESTADO_USUARIO[
                                                            estadoUsuario
                                                        ]
                                                    }
                                                </span>
                                            </td>
                                            <td>{user.ubicacionId || '-'}</td>
                                            <td className="usuarios-col-acciones">
                                                <Link
                                                    to={`/usuarios/${user.id}`}
                                                    className="btn-usuario-accion"
                                                >
                                                    Ver / editar
                                                </Link>
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>
            )}

            <div className="pagination">
                <span>Total: {totalItems} usuarios</span>
                <div className="pagination-controls">
                    <button
                        disabled={page <= 1 || loading}
                        onClick={() => setPage((p) => p - 1)}
                        className="btn-pagination"
                    >
                        Anterior
                    </button>
                    <span className="page-info">
                        Página {page} de {totalPages}
                    </span>
                    <button
                        disabled={page >= totalPages || loading}
                        onClick={() => setPage((p) => p + 1)}
                        className="btn-pagination"
                    >
                        Siguiente
                    </button>
                </div>
            </div>
        </div>
    );
};
