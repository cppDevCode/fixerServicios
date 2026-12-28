import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { CasillaRecaptcha } from '../components/auth/CasillaRecaptcha';
import {
  IResultadoVerificacionOtp,
  PropositoOtp,
  VerificacionOtpForm,
} from '../components/auth/VerificacionOtpForm';
import { guardarSesionUsuario } from '../services/sesion.service';
import { obtenerPrestadores } from '../services/prestador.service';
import './Auth.css';

export const LoginPage = () => {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mostrarPassword, setMostrarPassword] = useState(false);
  const [recaptchaToken, setRecaptchaToken] = useState<string | null>(null);
  const [reinicioRecaptcha, setReinicioRecaptcha] = useState(0);
  const [otpPendiente, setOtpPendiente] = useState<{
    email: string;
    proposito: PropositoOtp;
  } | null>(null);

  const API_URL = '/api/v1';

  const completarSesionExitosa = async (datos: IResultadoVerificacionOtp) => {
    const usuario = datos.usuario;

    if (usuario.rol === 'PRESTADOR') {
      let idPrestador = Number(usuario.prestadorId);

      if (!Number.isInteger(idPrestador) || idPrestador <= 0) {
        try {
          const respuestaPrestadores = await obtenerPrestadores({
            limit: 100,
            search: `${usuario.nombre} ${usuario.apellido ?? ''}`.trim(),
          });

          const prestadorEncontrado = respuestaPrestadores.datos.find(
            (p) =>
              p.nombre.toLowerCase().trim() ===
                String(usuario.nombre ?? '').toLowerCase().trim() &&
              p.apellido.toLowerCase().trim() ===
                String(usuario.apellido ?? '').toLowerCase().trim()
          );

          if (prestadorEncontrado) {
            idPrestador = prestadorEncontrado.id;
          }
        } catch {
          // Mantiene respaldo de prestadorId
        }
      }

      if (!Number.isInteger(idPrestador) || idPrestador <= 0) {
        idPrestador = Number(localStorage.getItem('prestadorId')) || 1;
      }

      const usuarioConFicha = {
        ...usuario,
        prestadorId: idPrestador,
      };

      guardarSesionUsuario(datos.token, usuarioConFicha);
      navigate(`/prestadores/${idPrestador}`);
    } else if (usuario.rol === 'ADMIN') {
      guardarSesionUsuario(datos.token, usuario);
      navigate('/prestadores');
    } else {
      guardarSesionUsuario(datos.token, usuario);
      navigate('/');
    }
  };

  const manejarVolverDeOtp = () => {
    setOtpPendiente(null);
    setError(null);
    setRecaptchaToken(null);
    setReinicioRecaptcha((prev) => prev + 1);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!recaptchaToken) {
      setError('Completá la verificación reCAPTCHA');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const response = await fetch(`${API_URL}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, recaptchaToken }),
      });

      const result = await response.json();

      if (result.code === 200) {
        if (result.data?.requiereOtp) {
          setOtpPendiente({
            email: result.data.email || email,
            proposito: result.data.proposito || 'LOGIN',
          });
        } else if (result.data?.token && result.data?.usuario) {
          await completarSesionExitosa(result.data as IResultadoVerificacionOtp);
        }
      } else {
        setError(result.msg || 'Credenciales inválidas');
        setRecaptchaToken(null);
        setReinicioRecaptcha((prev) => prev + 1);
      }
    } catch {
      setError('No se pudo conectar con el servidor.');
      setRecaptchaToken(null);
      setReinicioRecaptcha((prev) => prev + 1);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-container">
      <div className="auth-card">
        <div className="auth-header">
          <h2 className="registro-titulo">
            {otpPendiente ? 'Verificá tu identidad' : 'Iniciar Sesión'}
          </h2>
          <p className="auth-subtitle">
            Soluciones para tu hogar
          </p>
        </div>

        {otpPendiente ? (
          <VerificacionOtpForm
            email={otpPendiente.email}
            proposito={otpPendiente.proposito}
            onExito={completarSesionExitosa}
            onVolver={manejarVolverDeOtp}
          />
        ) : (
          <>
            {error && <div className="error-message">{error}</div>}

            <form onSubmit={handleLogin} className="auth-form">
              <div className="form-group">
                <label className="form-label">Correo Electrónico</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  placeholder="nombre@mail.com"
                  className="form-input"
                  autoComplete="email"
                />
              </div>

              <div className="form-group">
                <label className="form-label">Contraseña</label>

                <div className="password-input-wrapper">
                  <input
                    type={mostrarPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    placeholder="••••••••"
                    className="form-input"
                    autoComplete="current-password"
                  />

                  <button
                    type="button"
                    onClick={() => setMostrarPassword(!mostrarPassword)}
                    className="password-toggle"
                    aria-label={
                      mostrarPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'
                    }
                    aria-pressed={mostrarPassword}
                  >
                    {mostrarPassword ? (
                      <EyeOff size={20} />
                    ) : (
                      <Eye size={20} />
                    )}
                  </button>
                </div>
              </div>

              <div className="auth-recaptcha">
                <CasillaRecaptcha
                  key={reinicioRecaptcha}
                  onCambio={setRecaptchaToken}
                />
              </div>

              <button
                type="submit"
                disabled={loading || !recaptchaToken}
                className="btn-primary"
              >
                {loading ? 'Ingresando...' : 'Ingresar'}
              </button>
            </form>

            <div className="auth-links">
              <Link to="/recuperar-password" className="auth-link">
                ¿Olvidaste tu contraseña?
              </Link>

              <Link to="/registro" className="auth-link-gray">
                ¿No tenés cuenta? <span>Registrate</span>
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
