import { describe, it, expect, vi } from 'vitest';
import {
    EmailService,
    generarCodigoOtpNumerico,
    generarPasswordSeguraAleatoria,
    ITransporteCorreo,
} from '../service/email.service';

describe('EmailService, generador de contraseñas seguras y plantillas OTP / Recuperación', () => {
    it('generarPasswordSeguraAleatoria genera contraseñas aleatorias con mayúscula, minúscula, número y símbolo', () => {
        const generadas = new Set<string>();

        for (let i = 0; i < 20; i++) {
            const clave = generarPasswordSeguraAleatoria(12);
            expect(clave.length).toBe(12);
            expect(/[A-Z]/.test(clave)).toBe(true);
            expect(/[a-z]/.test(clave)).toBe(true);
            expect(/[0-9]/.test(clave)).toBe(true);
            expect(/[!@#$%&*_-]/.test(clave)).toBe(true);
            generadas.add(clave);
        }

        expect(generadas.size).toBe(20);
    });

    it('generarCodigoOtpNumerico genera códigos numéricos exactos de 6 dígitos por defecto', () => {
        for (let i = 0; i < 25; i++) {
            const codigo = generarCodigoOtpNumerico();
            expect(codigo).toMatch(/^\d{6}$/);
        }
    });

    it('EmailService.enviarCredencialesTemporales registra el correo enviado con la contraseña temporal', async () => {
        const service = new EmailService();
        const correo = await service.enviarCredencialesTemporales({
            destinatario: 'nuevo.pro@example.com',
            nombre: 'Sofía',
            apellido: 'Ledesma',
            passwordTemporal: 'Abc123!@#XYZ',
        });

        expect(correo.para).toBe('nuevo.pro@example.com');
        expect(correo.tipo).toBe('CREDENCIALES');
        expect(correo.passwordTemporal).toBe('Abc123!@#XYZ');
        expect(correo.cuerpoTexto).toContain('Sofía Ledesma');
        expect(correo.cuerpoTexto).toContain('Abc123!@#XYZ');
        expect(correo.cuerpoTexto).toContain('obligatoriamente cambiar');

        const ultimo = service.obtenerUltimoCorreoPara('nuevo.pro@example.com');
        expect(ultimo).toEqual(correo);
        expect(service.obtenerCorreosEnviados()).toHaveLength(1);
    });

    it('EmailService.enviarCodigoOtp genera correos diferenciados para REGISTRO y LOGIN (2FA)', async () => {
        const service = new EmailService();

        const otpRegistro = await service.enviarCodigoOtp({
            destinatario: 'registro@example.com',
            nombre: 'Julieta',
            codigo: '482910',
            proposito: 'REGISTRO',
            minutosValidez: 10,
        });

        expect(otpRegistro.tipo).toBe('OTP_REGISTRO');
        expect(otpRegistro.codigoOtp).toBe('482910');
        expect(otpRegistro.asunto).toContain('verificación de tu cuenta');
        expect(otpRegistro.cuerpoHtml).toContain('482910');
        expect(otpRegistro.cuerpoTexto).toContain('10 minutos');

        const otpLogin = await service.enviarCodigoOtp({
            destinatario: 'login@example.com',
            nombre: 'Marianela',
            codigo: '739104',
            proposito: 'LOGIN',
            minutosValidez: 5,
        });

        expect(otpLogin.tipo).toBe('OTP_LOGIN');
        expect(otpLogin.codigoOtp).toBe('739104');
        expect(otpLogin.asunto).toContain('inicio de sesión');
        expect(otpLogin.cuerpoTexto).toContain('5 minutos');
    });

    it('EmailService.enviarLinkRecuperacion despacha por transporte SMTP cuando está disponible y registra el enlace', async () => {
        const sendMailMock = vi
            .fn()
            .mockResolvedValue({ messageId: '<reset-001@fixer.local>' });
        const transporteMock: ITransporteCorreo = {
            sendMail: sendMailMock,
        };

        const service = new EmailService(transporteMock);
        const link = 'http://localhost:5173/restablecer-password?token=abc123token';

        const correo = await service.enviarLinkRecuperacion({
            destinatario: 'recupero@example.com',
            nombre: 'Carlos',
            linkReset: link,
            minutosValidez: 30,
        });

        expect(sendMailMock).toHaveBeenCalledTimes(1);
        expect(sendMailMock).toHaveBeenCalledWith(
            expect.objectContaining({
                to: 'recupero@example.com',
                subject: expect.stringContaining('Restablecimiento de contraseña'),
            })
        );
        expect(correo.modo).toBe('smtp');
        expect(correo.tipo).toBe('RECUPERACION_PASSWORD');
        expect(correo.linkRecuperacion).toBe(link);
        expect(correo.messageId).toBe('<reset-001@fixer.local>');
        expect(correo.cuerpoHtml).toContain(link);
    });
});
