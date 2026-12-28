import { afterEach, describe, it, expect, vi } from 'vitest';
import { IActualizarUsuarioPayload } from '../interfaces/usuario.interface';
import { TokenSeguridadRepository } from '../repository/tokenSeguridad.repository';
import { UbicacionRepository } from '../repository/ubicacion.repository';
import { UsuarioRepository } from '../repository/usuario.repository';
import { EmailService } from '../service/email.service';
import { OtpService } from '../service/otp.service';
import {
    compararPassword,
    hashearPassword,
} from '../service/password.service';
import {
    DURACION_BLOQUEO_MS,
    ESPERA_MINIMA_REENVIO_OTP_MS,
    ErrorCredencialesInvalidas,
    ErrorCuentaBloqueada,
    ErrorDemasiadosIntentosOtp,
    ErrorEnvioCorreoOtp,
    ErrorValidacionUsuario,
    UsuarioService,
    VENTANA_REENVIO_OTP_MS,
} from '../service/usuario.service';

describe('UsuarioService - Validaciones Unitarias', () => {
    const crearContextoAislado = () => {
        const repo = new UsuarioRepository();
        const ubicacionRepo = new UbicacionRepository();
        const tokenRepo = new TokenSeguridadRepository();
        const otpService = new OtpService(tokenRepo);
        const emailService = new EmailService();
        const service = new UsuarioService(
            repo,
            ubicacionRepo,
            otpService,
            emailService
        );
        return { repo, tokenRepo, otpService, emailService, service };
    };

    const crearServicioAislado = () => crearContextoAislado().service;

    afterEach(() => {
        vi.restoreAllMocks();
    });

    const datosBase = {
        nombre: 'Test',
        apellido: 'User',
        email: 'test@example.com',
        passwordHash: '123456',
        rol: 'USUARIO' as const,
        preguntaSecreta: '¿Nombre de tu primera mascota?',
        respuestaSecretaHash: 'Firulais',
        ubicacionId: undefined,
    };

    it('Debe rechazar un email con formato inválido', async () => {
        const service = crearServicioAislado();
        await expect(
            service.crearUsuario({ ...datosBase, email: 'correo-invalido' })
        ).rejects.toThrow('Formato de email inválido');
    });

    it('Debe rechazar una contraseña con menos de 6 caracteres', async () => {
        const service = crearServicioAislado();
        await expect(
            service.crearUsuario({ ...datosBase, passwordHash: '123' })
        ).rejects.toThrow('La contraseña debe tener al menos 6 caracteres');
    });

    it('Debe rechazar una respuesta secreta vacía', async () => {
        const service = crearServicioAislado();
        await expect(
            service.crearUsuario({ ...datosBase, respuestaSecretaHash: '' })
        ).rejects.toThrow('La respuesta secreta es obligatoria');
    });

    it('Debe aceptar datos válidos y crear el usuario', async () => {
        const service = crearServicioAislado();
        const nuevoUsuario = await service.crearUsuario(datosBase);
        expect(nuevoUsuario.email).toBe(datosBase.email);
        expect(nuevoUsuario.rol).toBe('USUARIO');
    });

    it('Debe guardar la contraseña hasheada en el repositorio al crear un usuario', async () => {
        const repo = new UsuarioRepository();
        const service = new UsuarioService(repo);

        const nuevoUsuario = await service.crearUsuario(datosBase);
        const guardado = await repo.findById(nuevoUsuario.id);

        expect(guardado).toBeDefined();
        if (!guardado) {
            expect.unreachable('El usuario debería existir en el repositorio');
        }
        expect(guardado.passwordHash).not.toBe(datosBase.passwordHash);
        expect(
            await compararPassword(datosBase.passwordHash, guardado.passwordHash)
        ).toBe(true);
    });

    describe('actualizarUsuario - lista blanca de campos de perfil', () => {
        it('ignora campos sensibles no permitidos y actualiza solo los campos de perfil', async () => {
            const repo = new UsuarioRepository();
            const service = new UsuarioService(repo);
            const antes = await repo.findById(2);
            expect(antes).toBeDefined();
            if (!antes) {
                expect.unreachable('El usuario debería existir en el repositorio');
            }

            const payloadConExtras = {
                nombre: 'Carlos Actualizado',
                passwordHash: 'clave-inyectada',
                rol: 'ADMIN',
                prestadorId: 99,
                debeCambiarPassword: true,
                bloqueadoHasta: '2099-01-01T00:00:00.000Z',
            } as unknown as IActualizarUsuarioPayload;

            await service.actualizarUsuario(2, payloadConExtras);

            const despues = await repo.findById(2);
            expect(despues).toBeDefined();
            if (!despues) {
                expect.unreachable('El usuario debería seguir existiendo en el repositorio');
            }

            expect(despues.nombre).toBe('Carlos Actualizado');
            expect(despues.passwordHash).toBe(antes.passwordHash);
            expect(despues.rol).toBe(antes.rol);
            expect(despues.prestadorId).toBe(antes.prestadorId);
            expect(despues.debeCambiarPassword).toBe(antes.debeCambiarPassword);
            expect(despues.bloqueadoHasta).toBe(antes.bloqueadoHasta);
        });

        it('al actualizar solo el nombre conserva el apellido y el email', async () => {
            const repo = new UsuarioRepository();
            const service = new UsuarioService(repo);
            const antes = await repo.findById(3);
            expect(antes).toBeDefined();
            if (!antes) {
                expect.unreachable('El usuario debería existir en el repositorio');
            }

            const actualizado = await service.actualizarUsuario(3, {
                nombre: 'Berta María',
            });

            expect(actualizado.nombre).toBe('Berta María');
            expect(actualizado.apellido).toBe(antes.apellido);
            expect(actualizado.email).toBe(antes.email);

            const guardado = await repo.findById(3);
            expect(guardado?.nombre).toBe('Berta María');
            expect(guardado?.apellido).toBe(antes.apellido);
            expect(guardado?.email).toBe(antes.email);
        });
    });

    describe('cambiarPasswordAutenticado y política de bloqueo por 30 minutos', () => {
        it('valida que la nueva contraseña tenga al menos 6 caracteres, coincida en ambas entradas y difiera de la actual', async () => {
            const service = crearServicioAislado();

            await expect(
                service.cambiarPasswordAutenticado(2, {
                    passwordActual: '123456',
                    nuevaPassword: 'abc',
                    confirmarPassword: 'abc',
                })
            ).rejects.toThrow(ErrorValidacionUsuario);

            await expect(
                service.cambiarPasswordAutenticado(2, {
                    passwordActual: '123456',
                    nuevaPassword: 'nuevaClave1',
                    confirmarPassword: 'otraClave2',
                })
            ).rejects.toThrow('La nueva contraseña y su confirmación no coinciden');

            await expect(
                service.cambiarPasswordAutenticado(2, {
                    passwordActual: '123456',
                    nuevaPassword: '123456',
                    confirmarPassword: '123456',
                })
            ).rejects.toThrow(
                'La nueva contraseña debe ser diferente a la contraseña actual'
            );
        });

        it('actualiza la contraseña cuando la actual coincide y permite iniciar sesión con la nueva', async () => {
            const { service, emailService } = crearContextoAislado();

            const resultado = await service.cambiarPasswordAutenticado(2, {
                passwordActual: '123456',
                nuevaPassword: 'NuevaClave2026',
                confirmarPassword: 'NuevaClave2026',
            });

            expect(resultado.mensaje).toBe('Contraseña actualizada exitosamente');

            await expect(
                service.login('carlos@example.com', '123456')
            ).rejects.toThrow('Credenciales inválidas');

            let codigoOtp = '';
            vi.spyOn(emailService, 'enviarCodigoOtp').mockImplementationOnce(
                async (datos) => {
                    codigoOtp = datos.codigo;
                    return {
                        para: datos.destinatario,
                        asunto: 'Código OTP',
                        cuerpoTexto: datos.codigo,
                        cuerpoHtml: datos.codigo,
                        passwordTemporal: '',
                        tipo: 'OTP_LOGIN',
                        codigoOtp: datos.codigo,
                        enviadoEn: new Date().toISOString(),
                        modo: 'simulado',
                    };
                }
            );

            const pasoLogin = await service.login(
                'carlos@example.com',
                'NuevaClave2026'
            );
            expect(pasoLogin).toEqual({
                requiereOtp: true,
                email: 'carlos@example.com',
                proposito: 'LOGIN',
            });

            const sesion = await service.verificarOtp(
                'carlos@example.com',
                codigoOtp,
                'LOGIN'
            );
            expect(sesion.usuario.id).toBe(2);
        });

        it('bloquea la cuenta por 30 minutos tras 3 intentos fallidos de contraseña actual y la desbloquea al expirar el plazo', async () => {
            const { service, emailService } = crearContextoAislado();
            const t0 = new Date('2026-11-24T20:00:00.000Z').getTime();

            // Intento fallido 1 -> quedan 2 intentos
            try {
                await service.cambiarPasswordAutenticado(
                    2,
                    {
                        passwordActual: 'incorrecta1',
                        nuevaPassword: 'NuevaClave2026',
                        confirmarPassword: 'NuevaClave2026',
                    },
                    t0
                );
                expect.unreachable('Debía lanzar ErrorCredencialesInvalidas');
            } catch (err) {
                expect(err).toBeInstanceOf(ErrorCredencialesInvalidas);
                expect((err as ErrorCredencialesInvalidas).intentosRestantes).toBe(2);
            }

            // Intento fallido 2 -> queda 1 intento
            try {
                await service.cambiarPasswordAutenticado(
                    2,
                    {
                        passwordActual: 'incorrecta2',
                        nuevaPassword: 'NuevaClave2026',
                        confirmarPassword: 'NuevaClave2026',
                    },
                    t0 + 1000
                );
                expect.unreachable('Debía lanzar ErrorCredencialesInvalidas');
            } catch (err) {
                expect(err).toBeInstanceOf(ErrorCredencialesInvalidas);
                expect((err as ErrorCredencialesInvalidas).intentosRestantes).toBe(1);
            }

            // Intento fallido 3 -> cuenta bloqueada por 30 minutos
            try {
                await service.cambiarPasswordAutenticado(
                    2,
                    {
                        passwordActual: 'incorrecta3',
                        nuevaPassword: 'NuevaClave2026',
                        confirmarPassword: 'NuevaClave2026',
                    },
                    t0 + 2000
                );
                expect.unreachable('Debía lanzar ErrorCuentaBloqueada');
            } catch (err) {
                expect(err).toBeInstanceOf(ErrorCuentaBloqueada);
                expect((err as ErrorCuentaBloqueada).minutosRestantes).toBe(30);
            }

            // A los 10 minutos sigue bloqueada incluso enviando la contraseña correcta (tanto cambio como login)
            const aLos10Min = t0 + 2000 + 10 * 60 * 1000;
            await expect(
                service.cambiarPasswordAutenticado(
                    2,
                    {
                        passwordActual: '123456',
                        nuevaPassword: 'NuevaClave2026',
                        confirmarPassword: 'NuevaClave2026',
                    },
                    aLos10Min
                )
            ).rejects.toThrow(ErrorCuentaBloqueada);

            await expect(
                service.login('carlos@example.com', '123456', aLos10Min)
            ).rejects.toThrow(ErrorCuentaBloqueada);

            // Pasados los 30 minutos, el bloqueo expira y permite cambiar la contraseña y loguearse
            const trasDesbloqueo = t0 + 2000 + DURACION_BLOQUEO_MS + 1000;
            const res = await service.cambiarPasswordAutenticado(
                2,
                {
                    passwordActual: '123456',
                    nuevaPassword: 'ClaveDesbloqueada1',
                    confirmarPassword: 'ClaveDesbloqueada1',
                },
                trasDesbloqueo
            );
            expect(res.mensaje).toBe('Contraseña actualizada exitosamente');

            let codigoOtp = '';
            vi.spyOn(emailService, 'enviarCodigoOtp').mockImplementationOnce(
                async (datos) => {
                    codigoOtp = datos.codigo;
                    return {
                        para: datos.destinatario,
                        asunto: 'Código OTP',
                        cuerpoTexto: datos.codigo,
                        cuerpoHtml: datos.codigo,
                        passwordTemporal: '',
                        tipo: 'OTP_LOGIN',
                        codigoOtp: datos.codigo,
                        enviadoEn: new Date().toISOString(),
                        modo: 'simulado',
                    };
                }
            );

            const pasoLoginOk = await service.login(
                'carlos@example.com',
                'ClaveDesbloqueada1',
                trasDesbloqueo + 1000
            );
            expect(pasoLoginOk).toEqual({
                requiereOtp: true,
                email: 'carlos@example.com',
                proposito: 'LOGIN',
            });

            const loginOk = await service.verificarOtp(
                'carlos@example.com',
                codigoOtp,
                'LOGIN',
                trasDesbloqueo + 2000
            );
            expect(loginOk.usuario.id).toBe(2);
        });

        it('exige pregunta y respuesta secreta cuando el usuario tiene debeCambiarPassword activo (alta desde admin) y las persiste', async () => {
            const repo = new UsuarioRepository();
            const service = new UsuarioService(repo);
            const passwordTemporalHash = await hashearPassword('TempPass!2026');
            const nuevo = await repo.create({
                nombre: 'Nicolás',
                apellido: 'Onboarding',
                email: 'nicolas.onboarding@example.com',
                passwordHash: passwordTemporalHash,
                rol: 'PRESTADOR',
                prestadorId: 1,
                debeCambiarPassword: true,
            });

            await expect(
                service.cambiarPasswordAutenticado(nuevo.id, {
                    passwordActual: 'TempPass!2026',
                    nuevaPassword: 'MiClaveFinal#26',
                    confirmarPassword: 'MiClaveFinal#26',
                })
            ).rejects.toThrow('pregunta secreta');

            await expect(
                service.cambiarPasswordAutenticado(nuevo.id, {
                    passwordActual: 'TempPass!2026',
                    nuevaPassword: 'MiClaveFinal#26',
                    confirmarPassword: 'MiClaveFinal#26',
                    preguntaSecreta: '¿Ciudad de nacimiento?',
                    respuestaSecreta: '   ',
                })
            ).rejects.toThrow('respuesta secreta es obligatoria');

            const res = await service.cambiarPasswordAutenticado(nuevo.id, {
                passwordActual: 'TempPass!2026',
                nuevaPassword: 'MiClaveFinal#26',
                confirmarPassword: 'MiClaveFinal#26',
                preguntaSecreta: '¿Ciudad de nacimiento?',
                respuestaSecreta: 'Córdoba',
            });
            expect(res.mensaje).toContain('pregunta secreta');

            const pregunta = await service.obtenerPreguntaSecreta(
                'nicolas.onboarding@example.com'
            );
            expect(pregunta.preguntaSecreta).toBe('¿Ciudad de nacimiento?');

            const rec = await service.recuperarPassword(
                'nicolas.onboarding@example.com',
                'Córdoba'
            );
            expect(rec.mensaje).toBe('Contraseña restablecida exitosamente');
        });
    });

    describe('Login con segundo factor OTP (login, verificarOtp y reenviarOtp)', () => {
        it('login con credenciales correctas envía OTP por correo sin emitir JWT y lanza ErrorEnvioCorreoOtp (503) si falla el envío', async () => {
            const { service, emailService } = crearContextoAislado();
            const spyCorreo = vi.spyOn(emailService, 'enviarCodigoOtp');

            const paso = await service.login('bruna@example.com', '123456');

            expect(paso).toEqual({
                requiereOtp: true,
                email: 'bruna@example.com',
                proposito: 'LOGIN',
            });
            expect(spyCorreo).toHaveBeenCalledTimes(1);
            expect(spyCorreo).toHaveBeenCalledWith(
                expect.objectContaining({
                    destinatario: 'bruna@example.com',
                    proposito: 'LOGIN',
                })
            );

            spyCorreo.mockRejectedValueOnce(new Error('Fallo SMTP'));
            await expect(
                service.login('bruna@example.com', '123456')
            ).rejects.toThrow(ErrorEnvioCorreoOtp);
        });

        it('verificarOtp marca emailVerificado en true, devuelve el JWT con el formato de sesión y rechaza cuentas bloqueadas o sin código', async () => {
            const { repo, service, emailService } = crearContextoAislado();
            const t0 = new Date('2026-12-27T16:00:00.000Z').getTime();

            // Usuario inexistente y usuario sin OTP -> mismo mensaje genérico
            await expect(
                service.verificarOtp('noexiste@example.com', '123456', 'LOGIN', t0)
            ).rejects.toThrow('Código de verificación inválido o expirado');

            await expect(
                service.verificarOtp('berta@example.com', '123456', 'LOGIN', t0)
            ).rejects.toThrow('Código de verificación inválido o expirado');

            let codigoOtp = '';
            vi.spyOn(emailService, 'enviarCodigoOtp').mockImplementationOnce(
                async (datos) => {
                    codigoOtp = datos.codigo;
                    return {
                        para: datos.destinatario,
                        asunto: 'Código OTP',
                        cuerpoTexto: datos.codigo,
                        cuerpoHtml: datos.codigo,
                        passwordTemporal: '',
                        tipo: 'OTP_LOGIN',
                        codigoOtp: datos.codigo,
                        enviadoEn: new Date().toISOString(),
                        modo: 'simulado',
                    };
                }
            );

            await service.login('berta@example.com', '123456', t0);
            const sesion = await service.verificarOtp(
                'berta@example.com',
                codigoOtp,
                'LOGIN',
                t0 + 5000
            );

            expect(sesion.token).toBeTruthy();
            expect(sesion.usuario).toMatchObject({
                id: 3,
                email: 'berta@example.com',
                rol: 'USUARIO',
            });

            const bertaGuardada = await repo.findById(3);
            expect(bertaGuardada?.emailVerificado).toBe(true);

            // Si la cuenta está bloqueada, verificarOtp lanza ErrorCuentaBloqueada (423)
            await repo.update(3, {
                bloqueadoHasta: new Date(t0 + DURACION_BLOQUEO_MS).toISOString(),
            });
            await expect(
                service.verificarOtp('berta@example.com', '123456', 'LOGIN', t0 + 10_000)
            ).rejects.toThrow(ErrorCuentaBloqueada);
        });

        it('reenviarOtp solo genera un código nuevo si existe uno sin usar dentro de 30 minutos y respeta espera mínima de 60 segundos', async () => {
            const { service, emailService } = crearContextoAislado();
            const t0 = new Date('2026-12-27T16:00:00.000Z').getTime();

            const codigosEnviados: string[] = [];
            const spyCorreo = vi
                .spyOn(emailService, 'enviarCodigoOtp')
                .mockImplementation(async (datos) => {
                    codigosEnviados.push(datos.codigo);
                    return {
                        para: datos.destinatario,
                        asunto: 'Código OTP',
                        cuerpoTexto: datos.codigo,
                        cuerpoHtml: datos.codigo,
                        passwordTemporal: '',
                        tipo:
                            datos.proposito === 'REGISTRO'
                                ? 'OTP_REGISTRO'
                                : 'OTP_LOGIN',
                        codigoOtp: datos.codigo,
                        enviadoEn: new Date().toISOString(),
                        modo: 'simulado',
                    };
                });

            // Sin login previo ni usuario existente -> mensaje genérico sin enviar correo
            const resInexistente = await service.reenviarOtp(
                'inexistente@example.com',
                'LOGIN',
                t0
            );
            const resSinCodigo = await service.reenviarOtp(
                'berta@example.com',
                'LOGIN',
                t0
            );
            expect(resSinCodigo.mensaje).toBe(resInexistente.mensaje);
            expect(spyCorreo).not.toHaveBeenCalled();

            // Login válido genera primer código
            await service.login('berta@example.com', '123456', t0);
            expect(spyCorreo).toHaveBeenCalledTimes(1);

            // Antes de 60 segundos -> ErrorDemasiadosIntentosOtp (429)
            await expect(
                service.reenviarOtp('berta@example.com', 'LOGIN', t0 + 30_000)
            ).rejects.toThrow(ErrorDemasiadosIntentosOtp);
            expect(spyCorreo).toHaveBeenCalledTimes(1);

            // Pasados los 60 segundos y dentro de los 30 minutos -> genera nuevo código
            const tReenvio = t0 + ESPERA_MINIMA_REENVIO_OTP_MS + 1000;
            const resReenvio = await service.reenviarOtp(
                'berta@example.com',
                'LOGIN',
                tReenvio
            );
            expect(resReenvio.mensaje).toBe(resInexistente.mensaje);
            expect(spyCorreo).toHaveBeenCalledTimes(2);

            // Pasados más de 30 minutos desde el último código -> no envía correo y responde genérico
            const tFueraVentana = tReenvio + VENTANA_REENVIO_OTP_MS + 1000;
            await service.reenviarOtp('berta@example.com', 'LOGIN', tFueraVentana);
            expect(spyCorreo).toHaveBeenCalledTimes(2);

            // Al verificar el segundo código (marca usadoEn), un reenvío posterior tampoco genera código nuevo
            const codigoVigente = codigosEnviados[1];
            const sesion = await service.verificarOtp(
                'berta@example.com',
                codigoVigente,
                'LOGIN',
                tReenvio + 2000
            );
            expect(sesion.usuario.id).toBe(3);

            await service.reenviarOtp(
                'berta@example.com',
                'LOGIN',
                tReenvio + ESPERA_MINIMA_REENVIO_OTP_MS + 5000
            );
            expect(spyCorreo).toHaveBeenCalledTimes(2);
        });
    });

    describe('Registro con OTP (registrarUsuarioConOtp y verificarOtp REGISTRO)', () => {
        it('crea el usuario con emailVerificado en false, envía OTP REGISTRO y permite verificarlo con verificarOtp', async () => {
            const { repo, service, emailService } = crearContextoAislado();
            const t0 = new Date('2026-12-28T13:00:00.000Z').getTime();

            let codigoCapturado = '';
            const spyCorreo = vi
                .spyOn(emailService, 'enviarCodigoOtp')
                .mockImplementationOnce(async (datos) => {
                    codigoCapturado = datos.codigo;
                    return {
                        para: datos.destinatario,
                        asunto: 'Código OTP',
                        cuerpoTexto: datos.codigo,
                        cuerpoHtml: datos.codigo,
                        passwordTemporal: '',
                        tipo: 'OTP_REGISTRO',
                        codigoOtp: datos.codigo,
                        enviadoEn: new Date().toISOString(),
                        modo: 'simulado',
                    };
                });
            spyCorreo.mockClear();

            let resultadoRegistro;
            try {
                resultadoRegistro = await service.registrarUsuarioConOtp(
                    datosBase,
                    t0
                );
                expect(spyCorreo).toHaveBeenCalledTimes(1);
                expect(spyCorreo).toHaveBeenCalledWith(
                    expect.objectContaining({
                        destinatario: datosBase.email,
                        proposito: 'REGISTRO',
                    })
                );
            } finally {
                spyCorreo.mockRestore();
            }

            expect(resultadoRegistro.requiereOtp).toBe(true);
            expect(resultadoRegistro.proposito).toBe('REGISTRO');
            expect(resultadoRegistro.correoEnviado).toBe(true);
            expect(resultadoRegistro.usuario.emailVerificado).toBe(false);

            const antesVerificar = await repo.findById(
                resultadoRegistro.usuario.id
            );
            expect(antesVerificar?.emailVerificado).toBe(false);

            const sesion = await service.verificarOtp(
                datosBase.email,
                codigoCapturado,
                'REGISTRO',
                t0 + 5000
            );

            expect(sesion.token).toBeTruthy();
            expect(sesion.usuario.id).toBe(resultadoRegistro.usuario.id);

            const despuesVerificar = await repo.findById(
                resultadoRegistro.usuario.id
            );
            expect(despuesVerificar?.emailVerificado).toBe(true);
        });

        it('si falla el envío de correo conserva el usuario creado con emailVerificado false, devuelve correoEnviado false y permite reenviar OTP REGISTRO tras 60s', async () => {
            const { repo, service, emailService } = crearContextoAislado();
            const t0 = new Date('2026-12-28T13:00:00.000Z').getTime();

            const spyFallo = vi
                .spyOn(emailService, 'enviarCodigoOtp')
                .mockRejectedValueOnce(new Error('SMTP no disponible'));
            spyFallo.mockClear();

            let resultadoRegistro;
            try {
                resultadoRegistro = await service.registrarUsuarioConOtp(
                    datosBase,
                    t0
                );
                expect(spyFallo).toHaveBeenCalledTimes(1);
            } finally {
                spyFallo.mockRestore();
            }

            expect(resultadoRegistro.correoEnviado).toBe(false);
            expect(resultadoRegistro.requiereOtp).toBe(true);
            expect(resultadoRegistro.proposito).toBe('REGISTRO');
            expect(resultadoRegistro.usuario.emailVerificado).toBe(false);

            const guardado = await repo.findById(resultadoRegistro.usuario.id);
            expect(guardado?.email).toBe(datosBase.email);
            expect(guardado?.emailVerificado).toBe(false);

            let codigoReenviado = '';
            const spyReenvio = vi
                .spyOn(emailService, 'enviarCodigoOtp')
                .mockImplementationOnce(async (datos) => {
                    codigoReenviado = datos.codigo;
                    return {
                        para: datos.destinatario,
                        asunto: 'Código OTP',
                        cuerpoTexto: datos.codigo,
                        cuerpoHtml: datos.codigo,
                        passwordTemporal: '',
                        tipo: 'OTP_REGISTRO',
                        codigoOtp: datos.codigo,
                        enviadoEn: new Date().toISOString(),
                        modo: 'simulado',
                    };
                });
            spyReenvio.mockClear();

            try {
                await service.reenviarOtp(
                    datosBase.email,
                    'REGISTRO',
                    t0 + ESPERA_MINIMA_REENVIO_OTP_MS + 1000
                );
                expect(spyReenvio).toHaveBeenCalledTimes(1);
            } finally {
                spyReenvio.mockRestore();
            }

            const sesion = await service.verificarOtp(
                datosBase.email,
                codigoReenviado,
                'REGISTRO',
                t0 + ESPERA_MINIMA_REENVIO_OTP_MS + 5000
            );
            expect(sesion.usuario.id).toBe(resultadoRegistro.usuario.id);
        });
    });
});
