import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CasillaRecaptcha } from '../../components/auth/CasillaRecaptcha';

describe('CasillaRecaptcha', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it('sin clave configurada muestra "reCAPTCHA no está configurado."', () => {
        vi.stubEnv('VITE_RECAPTCHA_SITE_KEY', '');

        const html = renderToStaticMarkup(
            createElement(CasillaRecaptcha, { onCambio: vi.fn() })
        );

        expect(html).toContain('role="alert"');
        expect(html).toContain('reCAPTCHA no está configurado.');
    });

    it('con clave configurada no muestra el mensaje de falta de configuración', () => {
        vi.stubEnv(
            'VITE_RECAPTCHA_SITE_KEY',
            '6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI'
        );

        const html = renderToStaticMarkup(
            createElement(CasillaRecaptcha, { onCambio: vi.fn() })
        );

        expect(html).not.toContain('reCAPTCHA no está configurado.');
    });
});
