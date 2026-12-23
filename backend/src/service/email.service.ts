import { randomInt } from 'node:crypto';
import nodemailer from 'nodemailer';

const MAYUSCULAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const MINUSCULAS = 'abcdefghijkmnopqrstuvwxyz';
const DIGITOS = '23456789';
const SIMBOLOS = '!@#$%&*_-';
const CONJUNTO_COMPLETO = `${MAYUSCULAS}${MINUSCULAS}${DIGITOS}${SIMBOLOS}`;

const REMITENTE_POR_DEFECTO = 'Fixer Servicios <no-reply@fixer.local>';

/**
 * Genera una contraseña aleatoria criptográficamente segura (crypto.randomInt)
 * que garantiza al menos 1 mayúscula, 1 minúscula, 1 dígito y 1 símbolo especial.
 */
export function generarPasswordSeguraAleatoria(longitud: number = 12): string {
    const largo = Math.max(10, longitud);
    const caracteres: string[] = [
        MAYUSCULAS[randomInt(0, MAYUSCULAS.length)],
        MINUSCULAS[randomInt(0, MINUSCULAS.length)],
        DIGITOS[randomInt(0, DIGITOS.length)],
        SIMBOLOS[randomInt(0, SIMBOLOS.length)],
    ];

    for (let i = caracteres.length; i < largo; i++) {
        caracteres.push(
            CONJUNTO_COMPLETO[randomInt(0, CONJUNTO_COMPLETO.length)]
        );
    }

    // Mezcla Fisher-Yates usando aleatoriedad criptográfica
    for (let i = caracteres.length - 1; i > 0; i--) {
        const j = randomInt(0, i + 1);
        [caracteres[i], caracteres[j]] = [caracteres[j], caracteres[i]];
    }

    return caracteres.join('');
}

/**
 * Genera un código numérico OTP criptográficamente seguro (por defecto de 6 dígitos)
 * listo para verificación de registro y autenticación en dos pasos (2FA).
 */
export function generarCodigoOtpNumerico(digitos: number = 6): string {
    const longitud = Math.min(Math.max(4, Math.trunc(digitos)), 8);
    let resultado = '';
    for (let i = 0; i < longitud; i++) {
        resultado += String(randomInt(0, 10));
    }
    return resultado;
}

export type ModoEnvioCorreo = 'smtp' | 'webhook' | 'simulado';

export type TipoCorreoTransaccional =
    | 'CREDENCIALES'
    | 'OTP_REGISTRO'
    | 'OTP_LOGIN'
    | 'RECUPERACION_PASSWORD';

export type PropositoCodigoOtp = 'REGISTRO' | 'LOGIN';

export interface ICorreoEnviado {
    para: string;
    asunto: string;
    cuerpoTexto: string;
    cuerpoHtml: string;
    passwordTemporal: string;
    tipo?: TipoCorreoTransaccional;
    codigoOtp?: string;
    linkRecuperacion?: string;
    messageId?: string;
    enviadoEn: string;
    modo: ModoEnvioCorreo;
}

export interface IDatosCorreoCredenciales {
    destinatario: string;
    nombre: string;
    apellido: string;
    passwordTemporal: string;
}

export interface IDatosCorreoOtp {
    destinatario: string;
    nombre?: string;
    codigo: string;
    proposito: PropositoCodigoOtp;
    minutosValidez?: number;
}

export interface IDatosCorreoRecuperacion {
    destinatario: string;
    nombre?: string;
    linkReset: string;
    minutosValidez?: number;
}

export interface ITransporteCorreo {
    sendMail(opciones: {
        from: string;
        to: string;
        subject: string;
        text: string;
        html: string;
    }): Promise<{ messageId?: string }>;
}

function escaparHtml(texto: string): string {
    return texto
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export class EmailService {
    private correosEnviados: ICorreoEnviado[] = [];
    private transporteSmtpCache?: ITransporteCorreo;

    constructor(private readonly transporteInyectado?: ITransporteCorreo) {}

    private obtenerRemitente(): string {
        return process.env.EMAIL_FROM?.trim() || REMITENTE_POR_DEFECTO;
    }

    private resolverTransporteSmtp(): ITransporteCorreo | null {
        if (this.transporteInyectado) {
            return this.transporteInyectado;
        }

        if (process.env.NODE_ENV === 'test') {
            return null;
        }

        const host = process.env.SMTP_HOST?.trim();
        if (!host) {
            return null;
        }

        if (!this.transporteSmtpCache) {
            const port = Number(process.env.SMTP_PORT) || 1025;
            const secure =
                process.env.SMTP_SECURE?.trim().toLowerCase() === 'true' ||
                port === 465;
            const user = process.env.SMTP_USER?.trim();
            const pass = process.env.SMTP_PASS?.trim();

            this.transporteSmtpCache = nodemailer.createTransport({
                host,
                port,
                secure,
                ...(user && pass ? { auth: { user, pass } } : {}),
            });
        }

        return this.transporteSmtpCache;
    }

    private async despacharCorreo(parametros: {
        para: string;
        asunto: string;
        cuerpoTexto: string;
        cuerpoHtml: string;
        tipo: TipoCorreoTransaccional;
        passwordTemporal?: string;
        codigoOtp?: string;
        linkRecuperacion?: string;
    }): Promise<ICorreoEnviado> {
        let modo: ModoEnvioCorreo = 'simulado';
        let messageId: string | undefined;

        const transporteSmtp = this.resolverTransporteSmtp();
        if (transporteSmtp) {
            try {
                const info = await transporteSmtp.sendMail({
                    from: this.obtenerRemitente(),
                    to: parametros.para,
                    subject: parametros.asunto,
                    text: parametros.cuerpoTexto,
                    html: parametros.cuerpoHtml,
                });
                modo = 'smtp';
                messageId = info?.messageId;
            } catch (error) {
                console.error(
                    '[EmailService] Error al enviar mediante SMTP; aplicando respaldo:',
                    error
                );
            }
        }

        if (modo === 'simulado') {
            const webhookUrl = process.env.EMAIL_WEBHOOK_URL?.trim();
            if (webhookUrl && process.env.NODE_ENV !== 'test') {
                try {
                    const res = await fetch(webhookUrl, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            to: parametros.para,
                            subject: parametros.asunto,
                            text: parametros.cuerpoTexto,
                            html: parametros.cuerpoHtml,
                        }),
                    });
                    if (res.ok) {
                        modo = 'webhook';
                    }
                } catch (error) {
                    console.error(
                        '[EmailService] Error al enviar mediante EMAIL_WEBHOOK_URL; usando modo simulado:',
                        error
                    );
                }
            }
        }

        const registro: ICorreoEnviado = {
            para: parametros.para,
            asunto: parametros.asunto,
            cuerpoTexto: parametros.cuerpoTexto,
            cuerpoHtml: parametros.cuerpoHtml,
            passwordTemporal: parametros.passwordTemporal ?? '',
            tipo: parametros.tipo,
            ...(parametros.codigoOtp !== undefined
                ? { codigoOtp: parametros.codigoOtp }
                : {}),
            ...(parametros.linkRecuperacion !== undefined
                ? { linkRecuperacion: parametros.linkRecuperacion }
                : {}),
            ...(messageId !== undefined ? { messageId } : {}),
            enviadoEn: new Date().toISOString(),
            modo,
        };

        this.correosEnviados.push(registro);

        if (process.env.NODE_ENV !== 'test') {
            console.info(
                `[EmailService:${modo}] (${registro.tipo}) Correo enviado a ${registro.para} | Asunto: "${registro.asunto}"`
            );
        }

        return { ...registro };
    }

    public async enviarCredencialesTemporales(
        datos: IDatosCorreoCredenciales
    ): Promise<ICorreoEnviado> {
        const asunto = 'Fixer Servicios — Tus credenciales temporales de acceso';
        const nombreCompleto = `${datos.nombre} ${datos.apellido}`.trim();
        const nombreHtml = escaparHtml(nombreCompleto);
        const correoHtml = escaparHtml(datos.destinatario);
        const claveHtml = escaparHtml(datos.passwordTemporal);

        const cuerpoTexto = [
            `Hola ${nombreCompleto},`,
            '',
            'Tu perfil profesional fue registrado en Fixer Servicios por un administrador.',
            '',
            'Tus credenciales temporales de ingreso son:',
            `  Correo: ${datos.destinatario}`,
            `  Contraseña temporal: ${datos.passwordTemporal}`,
            '',
            'Por motivos de seguridad, al iniciar sesión por primera vez se te solicitará obligatoriamente cambiar esta contraseña.',
            '',
            'Saludos,',
            'Equipo de Fixer Servicios',
        ].join('\n');

        const cuerpoHtml = [
            '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:0 auto;color:#1e293b;">',
            `<p>Hola <strong>${nombreHtml}</strong>,</p>`,
            '<p>Tu perfil profesional fue registrado en <strong>Fixer Servicios</strong> por un administrador.</p>',
            `<p><strong>Correo:</strong> ${correoHtml}<br/>`,
            `<strong>Contraseña temporal:</strong> <code style="background:#f1f5f9;padding:4px 8px;border-radius:4px;">${claveHtml}</code></p>`,
            '<p>Por motivos de seguridad, al iniciar sesión por primera vez deberás cambiar esta contraseña de forma obligatoria.</p>',
            '<p>Equipo de Fixer Servicios</p>',
            '</div>',
        ].join('');

        return this.despacharCorreo({
            para: datos.destinatario,
            asunto,
            cuerpoTexto,
            cuerpoHtml,
            tipo: 'CREDENCIALES',
            passwordTemporal: datos.passwordTemporal,
        });
    }

    public async enviarCodigoOtp(
        datos: IDatosCorreoOtp
    ): Promise<ICorreoEnviado> {
        const minutosValidez = Math.max(1, datos.minutosValidez ?? 10);
        const esRegistro = datos.proposito === 'REGISTRO';
        const tipo: TipoCorreoTransaccional = esRegistro
            ? 'OTP_REGISTRO'
            : 'OTP_LOGIN';
        const asunto = esRegistro
            ? 'Fixer Servicios — Código de verificación de tu cuenta'
            : 'Fixer Servicios — Código de autenticación de inicio de sesión';
        const saludo = datos.nombre?.trim()
            ? `Hola ${datos.nombre.trim()},`
            : 'Hola,';
        const saludoHtml = datos.nombre?.trim()
            ? `Hola <strong>${escaparHtml(datos.nombre.trim())}</strong>,`
            : 'Hola,';
        const descripcionAccion = esRegistro
            ? 'completar el registro y verificar tu correo electrónico en Fixer Servicios'
            : 'confirmar tu inicio de sesión en Fixer Servicios';
        const codigoHtml = escaparHtml(datos.codigo.trim());

        const cuerpoTexto = [
            saludo,
            '',
            `Utilizá el siguiente código de verificación para ${descripcionAccion}:`,
            '',
            `  Código: ${datos.codigo.trim()}`,
            '',
            `Este código es válido durante ${minutosValidez} minutos y es de un solo uso.`,
            'Si no solicitaste este código, podés ignorar este mensaje.',
            '',
            'Equipo de Fixer Servicios',
        ].join('\n');

        const cuerpoHtml = [
            '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:0 auto;color:#1e293b;">',
            `<p>${saludoHtml}</p>`,
            `<p>Utilizá el siguiente código de autenticación para ${descripcionAccion}:</p>`,
            '<div style="margin:20px 0;padding:16px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;text-align:center;">',
            `<span style="font-size:28px;font-weight:700;letter-spacing:6px;color:#0f172a;">${codigoHtml}</span>`,
            '</div>',
            `<p style="font-size:14px;color:#475569;">Este código expira en <strong>${minutosValidez} minutos</strong> y es de un solo uso. Si no realizaste esta solicitud, ignorá este correo.</p>`,
            '<p>Equipo de Fixer Servicios</p>',
            '</div>',
        ].join('');

        return this.despacharCorreo({
            para: datos.destinatario,
            asunto,
            cuerpoTexto,
            cuerpoHtml,
            tipo,
            codigoOtp: datos.codigo.trim(),
        });
    }

    public async enviarLinkRecuperacion(
        datos: IDatosCorreoRecuperacion
    ): Promise<ICorreoEnviado> {
        const minutosValidez = Math.max(1, datos.minutosValidez ?? 30);
        const asunto = 'Fixer Servicios — Restablecimiento de contraseña';
        const saludo = datos.nombre?.trim()
            ? `Hola ${datos.nombre.trim()},`
            : 'Hola,';
        const saludoHtml = datos.nombre?.trim()
            ? `Hola <strong>${escaparHtml(datos.nombre.trim())}</strong>,`
            : 'Hola,';
        const linkLimpio = datos.linkReset.trim();
        const linkHtml = escaparHtml(linkLimpio);

        const cuerpoTexto = [
            saludo,
            '',
            'Recibimos una solicitud para restablecer la contraseña de tu cuenta en Fixer Servicios.',
            'Ingresá al siguiente enlace para definir una nueva contraseña:',
            '',
            `  ${linkLimpio}`,
            '',
            `Este enlace expirará en ${minutosValidez} minutos y solo puede utilizarse una vez.`,
            'Si no solicitaste restablecer tu contraseña, no es necesario realizar ninguna acción.',
            '',
            'Equipo de Fixer Servicios',
        ].join('\n');

        const cuerpoHtml = [
            '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:0 auto;color:#1e293b;">',
            `<p>${saludoHtml}</p>`,
            '<p>Recibimos una solicitud para restablecer la contraseña de tu cuenta en <strong>Fixer Servicios</strong>.</p>',
            '<p style="margin:24px 0;text-align:center;">',
            `<a href="${linkHtml}" style="display:inline-block;padding:12px 24px;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:600;border-radius:6px;">Restablecer mi contraseña</a>`,
            '</p>',
            `<p style="font-size:13px;color:#475569;">Si el botón no funciona, copiá y pegá este enlace en tu navegador:<br/><a href="${linkHtml}" style="color:#2563eb;word-break:break-all;">${linkHtml}</a></p>`,
            `<p style="font-size:13px;color:#64748b;">Este enlace es válido por <strong>${minutosValidez} minutos</strong> y caduca automáticamente tras su uso.</p>`,
            '<p>Equipo de Fixer Servicios</p>',
            '</div>',
        ].join('');

        return this.despacharCorreo({
            para: datos.destinatario,
            asunto,
            cuerpoTexto,
            cuerpoHtml,
            tipo: 'RECUPERACION_PASSWORD',
            linkRecuperacion: linkLimpio,
        });
    }

    public obtenerCorreosEnviados(): ICorreoEnviado[] {
        return this.correosEnviados.map((c) => ({ ...c }));
    }

    public obtenerUltimoCorreoPara(email: string): ICorreoEnviado | undefined {
        const objetivo = email.trim().toLowerCase();
        for (let i = this.correosEnviados.length - 1; i >= 0; i--) {
            if (this.correosEnviados[i].para.trim().toLowerCase() === objetivo) {
                return { ...this.correosEnviados[i] };
            }
        }
        return undefined;
    }

    public limpiarHistorial(): void {
        this.correosEnviados = [];
    }
}

export const emailServiceSingleton = new EmailService();
