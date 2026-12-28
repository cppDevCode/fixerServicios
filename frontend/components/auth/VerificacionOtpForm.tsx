import { useEffect, useState } from 'react';
import { IUsuarioSesion } from '../../services/sesion.service';

const API_URL = '/api/v1';
const SEGUNDOS_COOLDOWN_REENVIO = 60;

export type PropositoOtp = 'LOGIN' | 'REGISTRO';

export interface IResultadoVerificacionOtp {
    token: string;
    usuario: IUsuarioSesion;
}

export interface VerificacionOtpFormProps {
    email: string;
    proposito: PropositoOtp;
    onExito: (datos: IResultadoVerificacionOtp) => void | Promise<void>;
    onVolver: () => void;
}

export function VerificacionOtpForm({
    email,
    proposito,
    onExito,
    onVolver,
}: VerificacionOtpFormProps) {
    const [codigo, setCodigo] = useState('');
    const [loading, setLoading] = useState(false);
    const [reenviando, setReenviando] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [mensajeInfo, setMensajeInfo] = useState<string | null>(null);
    const [segundosRestantes, setSegundosRestantes] = useState(
        SEGUNDOS_COOLDOWN_REENVIO
    );

    useEffect(() => {
        if (segundosRestantes <= 0) {
            return;
        }

        const temporizador = window.setTimeout(() => {
            setSegundosRestantes((prev) => Math.max(0, prev - 1));
        }, 1000);

        return () => window.clearTimeout(temporizador);
    }, [segundosRestantes]);

    const manejarCambioCodigo = (e: React.ChangeEvent<HTMLInputElement>) => {
        const soloDigitos = e.target.value.replace(/\D/g, '').slice(0, 6);
        setCodigo(soloDigitos);
    };

    const manejarVerificar = async (e: React.FormEvent) => {
        e.preventDefault();

        if (codigo.length !== 6) {
            setError('Ingresá el código de 6 dígitos');
            return;
        }

        setLoading(true);
        setError(null);
        setMensajeInfo(null);

        try {
            const response = await fetch(`${API_URL}/auth/verificar-otp`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, codigo, proposito }),
            });

            const result = await response.json();

            if (
                response.ok &&
                result.code === 200 &&
                result.data?.token &&
                result.data?.usuario
            ) {
                await onExito(result.data as IResultadoVerificacionOtp);
            } else {
                setError(
                    result.msg || 'Código de verificación inválido o expirado'
                );
            }
        } catch {
            setError('No se pudo conectar con el servidor.');
        } finally {
            setLoading(false);
        }
    };

    const manejarReenviar = async () => {
        if (reenviando || segundosRestantes > 0) {
            return;
        }

        setReenviando(true);
        setError(null);
        setMensajeInfo(null);

        try {
            const response = await fetch(`${API_URL}/auth/reenviar-otp`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, proposito }),
            });

            const result = await response.json();

            if (response.ok && result.code === 200) {
                setMensajeInfo(
                    result.msg || 'Enviamos un nuevo código a tu correo'
                );
                setSegundosRestantes(SEGUNDOS_COOLDOWN_REENVIO);
            } else {
                setError(result.msg || 'No se pudo reenviar el código');
                const segundosServidor = Number(result.data?.segundosRestantes);
                if (
                    (response.status === 429 || result.code === 429) &&
                    Number.isFinite(segundosServidor) &&
                    segundosServidor > 0
                ) {
                    setSegundosRestantes(Math.ceil(segundosServidor));
                }
            }
        } catch {
            setError('No se pudo conectar con el servidor.');
        } finally {
            setReenviando(false);
        }
    };

    return (
        <div className="auth-otp-bloque">
            <p className="auth-otp-descripcion">
                Ingresá el código de 6 dígitos que enviamos a{' '}
                <strong>{email}</strong>.
            </p>

            {error && <div className="error-message">{error}</div>}
            {mensajeInfo && (
                <div className="success-message">{mensajeInfo}</div>
            )}

            <form onSubmit={manejarVerificar} className="auth-form">
                <div className="form-group">
                    <label htmlFor="otp-codigo" className="form-label">
                        Código de verificación
                    </label>
                    <input
                        id="otp-codigo"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        pattern="\d{6}"
                        maxLength={6}
                        value={codigo}
                        onChange={manejarCambioCodigo}
                        placeholder="000000"
                        className="form-input auth-otp-input"
                        required
                    />
                </div>

                <button
                    type="submit"
                    disabled={loading || codigo.length !== 6}
                    className="btn-primary"
                >
                    {loading ? 'Verificando...' : 'Verificar código'}
                </button>
            </form>

            <div className="auth-otp-acciones">
                <button
                    type="button"
                    onClick={manejarReenviar}
                    disabled={reenviando || segundosRestantes > 0}
                    className="btn-link-auth"
                >
                    {reenviando
                        ? 'Reenviando...'
                        : segundosRestantes > 0
                          ? `Reenviar código (${segundosRestantes}s)`
                          : 'Reenviar código'}
                </button>

                <button
                    type="button"
                    onClick={onVolver}
                    disabled={loading}
                    className="btn-link-auth btn-link-auth--secundario"
                >
                    Volver
                </button>
            </div>
        </div>
    );
}
