import jwt, { SignOptions, TokenExpiredError } from 'jsonwebtoken';
import { RolUsuario } from '../interfaces/usuario.interface';

const ROLES_VALIDOS: ReadonlySet<RolUsuario> = new Set([
    'USUARIO',
    'PRESTADOR',
    'ADMIN',
]);

const SECRETO_DESARROLLO_FALLBACK = 'fixer_dev_jwt_secret_local_2026_utn';
const EXPIRACION_POR_DEFECTO: SignOptions['expiresIn'] = '8h';

export type MotivoErrorJwt =
    | 'TOKEN_AUSENTE'
    | 'TOKEN_MALFORMADO'
    | 'TOKEN_EXPIRADO'
    | 'TOKEN_INVALIDO';

export class ErrorAutenticacionJwt extends Error {
    public readonly statusCode = 401;

    constructor(
        message: string,
        public readonly motivo: MotivoErrorJwt = 'TOKEN_INVALIDO'
    ) {
        super(message);
        this.name = 'ErrorAutenticacionJwt';
    }
}

export interface IUsuarioAutenticadoJwt {
    id: number;
    email: string;
    rol: RolUsuario;
    prestadorId?: number;
    debeCambiarPassword?: boolean;
}

export interface IPayloadJwt {
    sub: number;
    email: string;
    rol: RolUsuario;
    prestadorId?: number;
    debeCambiarPassword?: boolean;
    iat?: number;
    exp?: number;
}

export function extraerTokenBearer(
    authorizationHeader?: string | string[]
): string | null {
    const valorRaw = Array.isArray(authorizationHeader)
        ? authorizationHeader[0]
        : authorizationHeader;

    if (typeof valorRaw !== 'string' || valorRaw.trim() === '') {
        return null;
    }

    const coincidencia = /^Bearer\s+(\S+)$/i.exec(valorRaw.trim());
    if (!coincidencia) {
        throw new ErrorAutenticacionJwt(
            'Formato de autorización inválido. Se esperaba "Bearer <token>"',
            'TOKEN_MALFORMADO'
        );
    }

    return coincidencia[1];
}

export function tieneEstructuraJwtCompacto(token: string): boolean {
    const partes = token.split('.');
    return partes.length === 3 && partes.every((parte) => parte.length > 0);
}

export class JwtService {
    constructor(
        private readonly secretoOverride?: string,
        private readonly expiresInOverride?: SignOptions['expiresIn']
    ) {}

    private obtenerSecreto(): string {
        if (this.secretoOverride && this.secretoOverride.trim() !== '') {
            return this.secretoOverride.trim();
        }

        const secretoEnv = process.env.JWT_SECRET?.trim();
        if (secretoEnv) {
            return secretoEnv;
        }

        if (process.env.NODE_ENV === 'production') {
            throw new Error(
                'Configuración crítica faltante: JWT_SECRET es obligatorio en entorno de producción'
            );
        }

        return SECRETO_DESARROLLO_FALLBACK;
    }

    private obtenerExpiracion(): SignOptions['expiresIn'] {
        if (this.expiresInOverride !== undefined) {
            return this.expiresInOverride;
        }

        const expEnv = process.env.JWT_EXPIRES_IN?.trim();
        return (expEnv as SignOptions['expiresIn']) || EXPIRACION_POR_DEFECTO;
    }

    public firmarToken(
        usuario: IUsuarioAutenticadoJwt,
        opciones?: { expiresIn?: SignOptions['expiresIn'] }
    ): string {
        const payload: Omit<IPayloadJwt, 'iat' | 'exp'> = {
            sub: usuario.id,
            email: usuario.email,
            rol: usuario.rol,
            ...(usuario.prestadorId !== undefined && usuario.prestadorId !== null
                ? { prestadorId: usuario.prestadorId }
                : {}),
            debeCambiarPassword: Boolean(usuario.debeCambiarPassword),
        };

        return jwt.sign(payload, this.obtenerSecreto(), {
            algorithm: 'HS256',
            expiresIn: opciones?.expiresIn ?? this.obtenerExpiracion(),
        });
    }

    public verificarToken(token: string): IUsuarioAutenticadoJwt {
        if (!token || !tieneEstructuraJwtCompacto(token)) {
            throw new ErrorAutenticacionJwt(
                'Token de autenticación malformado',
                'TOKEN_MALFORMADO'
            );
        }

        let decodificado: unknown;
        try {
            decodificado = jwt.verify(token, this.obtenerSecreto(), {
                algorithms: ['HS256'],
            });
        } catch (error: unknown) {
            if (error instanceof TokenExpiredError) {
                throw new ErrorAutenticacionJwt(
                    'El token de sesión ha expirado. Iniciá sesión nuevamente',
                    'TOKEN_EXPIRADO'
                );
            }
            throw new ErrorAutenticacionJwt(
                'Token de autenticación inválido',
                'TOKEN_INVALIDO'
            );
        }

        if (!decodificado || typeof decodificado !== 'object') {
            throw new ErrorAutenticacionJwt(
                'Payload de token inválido',
                'TOKEN_INVALIDO'
            );
        }

        const registro = decodificado as Record<string, unknown>;
        const id = Number(registro.sub);
        const rolRaw = String(registro.rol ?? '').toUpperCase() as RolUsuario;

        if (!Number.isInteger(id) || id <= 0 || !ROLES_VALIDOS.has(rolRaw)) {
            throw new ErrorAutenticacionJwt(
                'Claims de identidad inválidos en el token',
                'TOKEN_INVALIDO'
            );
        }

        const prestadorIdNum =
            registro.prestadorId !== undefined && registro.prestadorId !== null
                ? Number(registro.prestadorId)
                : undefined;

        return {
            id,
            email: typeof registro.email === 'string' ? registro.email : '',
            rol: rolRaw,
            ...(prestadorIdNum !== undefined &&
            Number.isInteger(prestadorIdNum) &&
            prestadorIdNum > 0
                ? { prestadorId: prestadorIdNum }
                : {}),
            debeCambiarPassword: Boolean(registro.debeCambiarPassword),
        };
    }
}

export const jwtServiceSingleton = new JwtService();
