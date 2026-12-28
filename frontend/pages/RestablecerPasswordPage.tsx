import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import './Auth.css';

const API_URL = '/api/v1';

export const RestablecerPasswordPage = () => {
  const [searchParams] = useSearchParams();
  const token = (searchParams.get('token') ?? '').trim();

  const [nuevaPassword, setNuevaPassword] = useState('');
  const [confirmarPassword, setConfirmarPassword] = useState('');
  const [mostrarNuevaPassword, setMostrarNuevaPassword] = useState(false);
  const [mostrarConfirmarPassword, setMostrarConfirmarPassword] =
    useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tokenRechazado, setTokenRechazado] = useState(false);
  const [confirmacion, setConfirmacion] = useState<string | null>(null);

  const handleRestablecer = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setTokenRechazado(false);

    if (nuevaPassword.length < 6) {
      setError('La contraseña debe tener al menos 6 caracteres');
      return;
    }

    if (nuevaPassword !== confirmarPassword) {
      setError('Las contraseñas no coinciden');
      return;
    }

    setLoading(true);

    try {
      const response = await fetch(`${API_URL}/auth/restablecer-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, nuevaPassword }),
      });

      const result = await response.json();

      if (response.ok && result.code === 200) {
        setConfirmacion(
          result.msg || 'Tu contraseña se restableció correctamente.'
        );
      } else {
        setError(
          result.msg ||
            'El enlace de restablecimiento es inválido o ha expirado.'
        );
        setTokenRechazado(true);
      }
    } catch {
      setError('No se pudo conectar con el servidor.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-container">
      <div className="auth-card">
        <div className="auth-header">
          <h2 className="registro-titulo">Restablecer Contraseña</h2>
          <p className="auth-subtitle">
            {confirmacion
              ? 'Ya podés iniciar sesión con tu nueva contraseña.'
              : 'Elegí una nueva contraseña para tu cuenta.'}
          </p>
        </div>

        {!token ? (
          <>
            <div className="error-message" role="alert">
              El enlace de restablecimiento no es válido o falta el token.
            </div>

            <div className="auth-links">
              <Link to="/recuperar-password" className="auth-link">
                Solicitar un nuevo enlace
              </Link>
              <Link to="/login" className="auth-link-gray">
                Volver al <span>Login</span>
              </Link>
            </div>
          </>
        ) : confirmacion ? (
          <>
            <div className="success-message">{confirmacion}</div>

            <div className="auth-links">
              <Link to="/login" className="auth-link">
                Ir a Iniciar Sesión
              </Link>
            </div>
          </>
        ) : (
          <>
            {error && (
              <div className="error-message" role="alert">
                {error}
              </div>
            )}

            <form onSubmit={handleRestablecer} className="auth-form">
              <div className="form-group">
                <label htmlFor="restablecer-nueva" className="form-label">
                  Nueva Contraseña
                </label>

                <div className="password-input-wrapper">
                  <input
                    id="restablecer-nueva"
                    type={mostrarNuevaPassword ? 'text' : 'password'}
                    value={nuevaPassword}
                    onChange={(e) => setNuevaPassword(e.target.value)}
                    required
                    placeholder="Mínimo 6 caracteres"
                    className="form-input"
                    autoComplete="new-password"
                  />

                  <button
                    type="button"
                    onClick={() =>
                      setMostrarNuevaPassword(!mostrarNuevaPassword)
                    }
                    className="password-toggle"
                    aria-label={
                      mostrarNuevaPassword
                        ? 'Ocultar contraseña'
                        : 'Mostrar contraseña'
                    }
                    aria-pressed={mostrarNuevaPassword}
                  >
                    {mostrarNuevaPassword ? (
                      <EyeOff size={20} />
                    ) : (
                      <Eye size={20} />
                    )}
                  </button>
                </div>
              </div>

              <div className="form-group">
                <label htmlFor="restablecer-confirmar" className="form-label">
                  Confirmar Contraseña
                </label>

                <div className="password-input-wrapper">
                  <input
                    id="restablecer-confirmar"
                    type={mostrarConfirmarPassword ? 'text' : 'password'}
                    value={confirmarPassword}
                    onChange={(e) => setConfirmarPassword(e.target.value)}
                    required
                    placeholder="Repetí tu nueva contraseña"
                    className="form-input"
                    autoComplete="new-password"
                  />

                  <button
                    type="button"
                    onClick={() =>
                      setMostrarConfirmarPassword(!mostrarConfirmarPassword)
                    }
                    className="password-toggle"
                    aria-label={
                      mostrarConfirmarPassword
                        ? 'Ocultar contraseña'
                        : 'Mostrar contraseña'
                    }
                    aria-pressed={mostrarConfirmarPassword}
                  >
                    {mostrarConfirmarPassword ? (
                      <EyeOff size={20} />
                    ) : (
                      <Eye size={20} />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="btn-primary"
              >
                {loading ? 'Guardando...' : 'Restablecer Contraseña'}
              </button>
            </form>

            <div className="auth-links">
              {tokenRechazado && (
                <Link to="/recuperar-password" className="auth-link">
                  Solicitar un nuevo enlace
                </Link>
              )}

              <Link to="/login" className="auth-link-gray">
                Volver al <span>Login</span>
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
