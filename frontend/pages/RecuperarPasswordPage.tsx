import { useState } from 'react';
import { Link } from 'react-router-dom';
import './Auth.css';

const API_URL = '/api/v1';

export const RecuperarPasswordPage = () => {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSolicitarEnlace = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMensaje(null);

    try {
      const response = await fetch(`${API_URL}/auth/recuperar-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });

      const result = await response.json();

      if (response.ok && result.code === 200) {
        setMensaje(
          result.msg ||
            result.data?.mensaje ||
            'Si el correo está registrado, enviamos un enlace para restablecer tu contraseña'
        );
      } else {
        setError(
          result.msg || 'No se pudo procesar la solicitud. Intentá nuevamente.'
        );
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
          <h2 className="registro-titulo">Recuperar Contraseña</h2>
          <p className="auth-subtitle">
            Ingresá tu correo y te enviaremos un enlace para crear una nueva
            contraseña.
          </p>
        </div>

        {error && <div className="error-message">{error}</div>}
        {mensaje && <div className="success-message">{mensaje}</div>}

        <form onSubmit={handleSolicitarEnlace} className="auth-form">
          <div className="form-group">
            <label htmlFor="recuperar-email" className="form-label">
              Correo Electrónico
            </label>
            <input
              id="recuperar-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              placeholder="nombre@mail.com"
              className="form-input"
              autoComplete="email"
            />
          </div>

          <button type="submit" disabled={loading} className="btn-primary">
            {loading ? 'Enviando...' : 'Enviar enlace de recuperación'}
          </button>
        </form>

        <div className="auth-links">
          <Link to="/login" className="auth-link-gray">
            Volver al <span>Login</span>
          </Link>
        </div>
      </div>
    </div>
  );
};
