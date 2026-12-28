import { randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';
import {
    ITokenSeguridad,
    ITokenSeguridadRepository,
    TipoTokenSeguridad,
} from '../interfaces/tokenSeguridad.interface';
import { tokenSeguridadRepositorySingleton } from '../repository/tokenSeguridad.repository';

export const DURACION_OTP_MS = 10 * 60 * 1000; // 10 minutos
export const MAX_INTENTOS_OTP = 5;

const COSTO_BCRYPT_PRODUCCION = 10;
const COSTO_BCRYPT_TEST = 4;

export type PropositoOtp = 'REGISTRO' | 'LOGIN';

export type MotivoRechazoOtp =
    | 'NO_EXISTE'
    | 'YA_USADO'
    | 'EXPIRADO'
    | 'INTENTOS_AGOTADOS'
    | 'CODIGO_INCORRECTO';

export interface IResultadoGeneracionOtp {
    codigo: string;
    expiraEn: Date;
    tokenId: number;
}

export type ResultadoVerificacionOtp =
    | {
          valido: true;
          tokenId: number;
      }
    | {
          valido: false;
          motivo: MotivoRechazoOtp;
          mensaje: string;
          intentosRestantes?: number;
      };

const MAPA_PROPOSITO_A_TIPO: Readonly<Record<PropositoOtp, TipoTokenSeguridad>> =
    {
        REGISTRO: 'OTP_REGISTRO',
        LOGIN: 'OTP_LOGIN',
    };

export function traducirPropositoATipo(
    proposito: PropositoOtp
): TipoTokenSeguridad {
    return MAPA_PROPOSITO_A_TIPO[proposito];
}

function obtenerCostoBcrypt(): number {
    return process.env.NODE_ENV === 'test'
        ? COSTO_BCRYPT_TEST
        : COSTO_BCRYPT_PRODUCCION;
}

function generarCodigoSeisDigitos(): string {
    return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

export class OtpService {
    constructor(
        private readonly repo: ITokenSeguridadRepository = tokenSeguridadRepositorySingleton
    ) {}

    public async obtenerUltimoToken(
        usuarioId: number,
        proposito: PropositoOtp
    ): Promise<ITokenSeguridad | null> {
        const tipo = traducirPropositoATipo(proposito);
        return this.repo.findUltimoPorUsuarioYTipo(usuarioId, tipo);
    }

    public async generar(
        usuarioId: number,
        proposito: PropositoOtp,
        ahora: Date = new Date()
    ): Promise<IResultadoGeneracionOtp> {
        const tipo = traducirPropositoATipo(proposito);

        await this.repo.invalidarActivosPorUsuarioYTipo(usuarioId, tipo, ahora);

        const codigo = generarCodigoSeisDigitos();
        const codigoHash = await bcrypt.hash(codigo, obtenerCostoBcrypt());
        const expiraEn = new Date(ahora.getTime() + DURACION_OTP_MS);

        const creado = await this.repo.create({
            usuarioId,
            tipo,
            codigoHash,
            expiraEn,
            createdAt: ahora,
        });

        return {
            codigo,
            expiraEn: creado.expiraEn,
            tokenId: creado.id,
        };
    }

    public async verificar(
        usuarioId: number,
        proposito: PropositoOtp,
        codigoPlano: string,
        ahora: Date = new Date()
    ): Promise<ResultadoVerificacionOtp> {
        const tipo = traducirPropositoATipo(proposito);
        const token = await this.repo.findUltimoPorUsuarioYTipo(
            usuarioId,
            tipo
        );

        if (!token) {
            return {
                valido: false,
                motivo: 'NO_EXISTE',
                mensaje: 'No existe un código de verificación activo',
            };
        }

        if (token.usadoEn !== null) {
            return {
                valido: false,
                motivo: 'YA_USADO',
                mensaje: 'El código de verificación ya fue utilizado',
            };
        }

        if (ahora.getTime() >= token.expiraEn.getTime()) {
            return {
                valido: false,
                motivo: 'EXPIRADO',
                mensaje: 'El código de verificación ha expirado',
            };
        }

        if (token.intentos >= MAX_INTENTOS_OTP) {
            return {
                valido: false,
                motivo: 'INTENTOS_AGOTADOS',
                mensaje:
                    'Superaste el máximo de intentos fallidos para este código',
                intentosRestantes: 0,
            };
        }

        const codigoLimpio =
            typeof codigoPlano === 'string' ? codigoPlano.trim() : '';
        const coincide =
            codigoLimpio.length > 0 &&
            (await bcrypt.compare(codigoLimpio, token.codigoHash));

        if (!coincide) {
            const actualizado = await this.repo.incrementarIntentos(token.id);
            const intentosActuales = actualizado?.intentos ?? token.intentos + 1;
            const intentosRestantes = Math.max(
                0,
                MAX_INTENTOS_OTP - intentosActuales
            );

            if (intentosActuales >= MAX_INTENTOS_OTP) {
                return {
                    valido: false,
                    motivo: 'INTENTOS_AGOTADOS',
                    mensaje:
                        'Superaste el máximo de intentos fallidos para este código',
                    intentosRestantes: 0,
                };
            }

            return {
                valido: false,
                motivo: 'CODIGO_INCORRECTO',
                mensaje: 'El código de verificación es incorrecto',
                intentosRestantes,
            };
        }

        await this.repo.marcarUsado(token.id, ahora);

        return {
            valido: true,
            tokenId: token.id,
        };
    }
}

export const otpServiceSingleton = new OtpService();
