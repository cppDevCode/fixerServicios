import { useState } from 'react';
import ReCAPTCHA from 'react-google-recaptcha';

export interface CasillaRecaptchaProps {
    onCambio: (token: string | null) => void;
}

export function CasillaRecaptcha({ onCambio }: CasillaRecaptchaProps) {
    const [errorCarga, setErrorCarga] = useState<boolean>(false);

    const claveSitioRaw = import.meta.env.VITE_RECAPTCHA_SITE_KEY;
    const claveSitio =
        typeof claveSitioRaw === 'string' ? claveSitioRaw.trim() : '';

    if (!claveSitio) {
        return <p role="alert">reCAPTCHA no está configurado.</p>;
    }

    const manejarCambio = (token: string | null) => {
        if (token) {
            setErrorCarga(false);
        }
        onCambio(token);
    };

    const manejarVencimiento = () => {
        onCambio(null);
    };

    const manejarErrorCarga = () => {
        setErrorCarga(true);
        onCambio(null);
    };

    return (
        <div>
            <ReCAPTCHA
                sitekey={claveSitio}
                hl="es-419"
                onChange={manejarCambio}
                onExpired={manejarVencimiento}
                onErrored={manejarErrorCarga}
            />
            {errorCarga && (
                <p role="alert">
                    No se pudo cargar reCAPTCHA. Revisá tu conexión.
                </p>
            )}
        </div>
    );
}
