import { IUsuario } from '../interfaces/usuario.interface';
import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { fetchAutenticado } from '../services/api.service';
import {
  construirHeadersAutenticacion,
  EVENTO_CAMBIO_SESION,
  obtenerUsuarioActual,
  puedeAdministrarUsuarios,
  type IUsuarioSesion,
} from '../services/sesion.service';

export const UsuariosPage = () => {
  const [usuarioActual, setUsuarioActual] = useState<IUsuarioSesion | null>(() =>
    obtenerUsuarioActual()
  );
  const esAdministrador = puedeAdministrarUsuarios(usuarioActual);

  const [usuarios, setUsuarios] = useState<IUsuario[]>([]);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportando, setExportando] = useState(false);
  const [errorExportacion, setErrorExportacion] = useState<string | null>(null);
  
  const API_URL = '/api/v1';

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

    const fetchUsuarios = async () => {
      setLoading(true);
      setError(null);
      try {
        const response = await fetchAutenticado(`${API_URL}/usuarios?page=${page}&limit=5&search=${search}`, {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            ...construirHeadersAutenticacion(usuarioActual),
          },
        });
        const result = await response.json();
        if (result.code === 200) {
          setUsuarios(result.data);
          setTotalPages(result.meta.totalPages);
          setTotalItems(result.meta.total);
        } else {
          setError(result.msg || 'Error al cargar los usuarios');
        }
      } catch {
        setError('No se pudo conectar con el servidor.');
      } finally {
        setLoading(false);
      }
    };
    const timer = setTimeout(() => { fetchUsuarios(); }, 300);
    return () => clearTimeout(timer);
  }, [page, search, esAdministrador, usuarioActual]);

  if (!esAdministrador) {
    return (
      <div className="usuarios-container" data-testid="acceso-denegado-usuarios">
        <div className="usuarios-header">
          <h2>Acceso Restringido</h2>
          <p>
            Solo los usuarios con rol <strong>ADMIN</strong> pueden administrar
            el padrón general de usuarios.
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
  };

  const handleExport = async () => {
      if (exportando) return;

      setExportando(true);
      setErrorExportacion(null);

      try {
          const params = new URLSearchParams({
              page: '1',
              limit: String(Math.max(totalItems, 1)),
              search,
          });

          const response = await fetchAutenticado(
              `${API_URL}/usuarios?${params.toString()}`,
              {
                  method: 'GET',
                  headers: {
                      'Content-Type': 'application/json',
                      ...construirHeadersAutenticacion(usuarioActual),
                  },
              }
          );

          const result = await response.json();

          if (!response.ok || result.code !== 200) {
              throw new Error(
                  result.msg || 'Error al exportar los usuarios'
              );
          }

          const datos = result.data.map((u: IUsuario) => ({
              'ID': u.id,
              'Nombre': u.nombre,
              'Apellido': u.apellido,
              'Email': u.email,
              'Rol': u.rol,
              'Ubicación ID': u.ubicacionId || '-',
          }));

          const worksheet = XLSX.utils.json_to_sheet(datos);
          const workbook = XLSX.utils.book_new();

          XLSX.utils.book_append_sheet(
              workbook,
              worksheet,
              'Usuarios'
          );

          XLSX.writeFile(workbook, 'Padron_Usuarios.xlsx');

      } catch (err) {
          setErrorExportacion(
              err instanceof Error
                  ? err.message
                  : 'No se pudo exportar el padrón de usuarios.'
          );
      } finally {
          setExportando(false);
      }
  };

  return (
    <div className="usuarios-container">
      <div className="usuarios-header">
        <h2>Gestión de Usuarios</h2>
        <p>Administrá los usuarios registrados en la plataforma.</p>
      </div>

      <div className="search-bar-flex">
        <input
          type="text"
          placeholder="Buscar por nombre, email o ciudad..."
          value={search}
          onChange={handleSearch}
          className="search-input"
        />
        {errorExportacion && (
            <div className="error-state" role="alert">
                {errorExportacion}
            </div>
        )}
        <button
            onClick={handleExport}
            className="btn-export"
            disabled={exportando || loading}
        >
            {exportando ? 'Exportando...' : '📥 Exportar a Excel'}
        </button>
      </div>

      {loading ? (
        <div className="loading-state">Cargando usuarios...</div>
      ) : error ? (
        <div className="error-state">{error}</div>
      ) : (
        <div className="table-container">
          <table className="usuarios-table">
            <thead>
              <tr>
                <th>ID</th><th>Nombre Completo</th><th>Email</th><th>Rol</th><th>Ubicación ID</th>
              </tr>
            </thead>
            <tbody>
              {usuarios.length === 0 ? (
                <tr><td colSpan={5} style={{ textAlign: 'center', padding: '2rem' }}>No se encontraron usuarios.</td></tr>
              ) : (
                usuarios.map((user) => (
                  <tr key={user.id}>
                    <td>
                      <Link to={`/usuarios/${user.id}`} className="usuario-link">{user.id}</Link>
                    </td>
                    <td>{user.nombre} {user.apellido}</td>
                    <td>{user.email}</td>
                    <td><span className={`badge badge-${user.rol.toLowerCase()}`}>{user.rol}</span></td>
                    <td>{user.ubicacionId || '-'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      <div className="pagination">
        <span>Total: {totalItems} usuarios</span>
        <div className="pagination-controls">
          <button disabled={page <= 1 || loading} onClick={() => setPage(p => p - 1)} className="btn-pagination">Anterior</button>
          <span className="page-info">Página {page} de {totalPages}</span>
          <button disabled={page >= totalPages || loading} onClick={() => setPage(p => p + 1)} className="btn-pagination">Siguiente</button>
        </div>
      </div>
    </div>
  );
};