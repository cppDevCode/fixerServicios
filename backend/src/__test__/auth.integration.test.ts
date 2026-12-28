import { afterEach, describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import { Servidor } from '../core/Servidor';
import { emailServiceSingleton } from '../service/email.service';
import { jwtServiceSingleton } from '../service/jwt.service';

const app = new Servidor().obtenerApp();

const simularEnvioOtp = (alCapturar: (codigo: string) => void) =>
  vi
    .spyOn(emailServiceSingleton, 'enviarCodigoOtp')
    .mockImplementationOnce(async (datos) => {
      alCapturar(datos.codigo);
      return {
        para: datos.destinatario,
        asunto: 'Código OTP',
        cuerpoTexto: datos.codigo,
        cuerpoHtml: datos.codigo,
        passwordTemporal: '',
        tipo: datos.proposito === 'REGISTRO' ? 'OTP_REGISTRO' : 'OTP_LOGIN',
        codigoOtp: datos.codigo,
        enviadoEn: new Date().toISOString(),
        modo: 'simulado',
      };
    });

const iniciarSesionConOtp = async (email: string, password: string) => {
  let codigoCapturado = '';
  const spyCorreo = simularEnvioOtp((codigo) => {
    codigoCapturado = codigo;
  });
  spyCorreo.mockClear();

  try {
    const resLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);

    expect(resLogin.body.data).toEqual({
      requiereOtp: true,
      email,
      proposito: 'LOGIN',
    });
    expect(resLogin.body.data).not.toHaveProperty('token');
    expect(spyCorreo).toHaveBeenCalledTimes(1);
    expect(codigoCapturado).toMatch(/^\d{6}$/);
  } finally {
    spyCorreo.mockRestore();
  }

  return request(app)
    .post('/api/v1/auth/verificar-otp')
    .send({ email, codigo: codigoCapturado, proposito: 'LOGIN' })
    .expect(200);
};

describe('Auth API - Integración', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('POST /api/v1/auth/login solicita OTP sin emitir JWT y POST /api/v1/auth/verificar-otp devuelve token y usuario', async () => {
    const res = await iniciarSesionConOtp('bruna@example.com', '123456');

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('code', 200);
    expect(res.body.data).toHaveProperty('token');
    expect(res.body.data.usuario).toHaveProperty('email', 'bruna@example.com');
  });

  it('POST /api/v1/auth/login debe devolver 401 con contraseña incorrecta', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'bruna@example.com', password: 'contraseña-incorrecta' });

    expect(res.status).toBe(401);
    expect(res.body).toHaveProperty('code', 401);
    expect(res.body.msg).toBe('Credenciales inválidas');
  });

  it('POST /api/v1/auth/login debe devolver 400 si faltan datos', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'bruna@example.com' }); // Sin contraseña

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('code', 400);
  });

  it('PATCH /api/v1/usuarios/:id/password verifica contraseña actual, bloquea 30 min al 3er fallo y exige coincidencia de la nueva clave', async () => {
    const emailPrueba = `prestador.lockout.${Date.now()}@example.com`;
    const registro = await request(app)
      .post('/api/v1/usuarios')
      .send({
        nombre: 'Matías',
        apellido: 'Seguridad',
        email: emailPrueba,
        password: 'claveInicial1',
        preguntaSecreta: '¿Mascota?',
        respuestaSecreta: 'Rex',
        esPrestador: true,
        especialidad: 'Plomería',
      })
      .expect(201);

    const userId: number = registro.body.data.usuario.id;
    const tokenPropio = jwtServiceSingleton.firmarToken({
      id: userId,
      email: emailPrueba,
      rol: 'PRESTADOR',
      prestadorId: registro.body.data.prestador.id,
    });
    const tokenOtroPrestador = jwtServiceSingleton.firmarToken({
      id: 999,
      email: 'otro@example.com',
      rol: 'PRESTADOR',
    });

    // Otro usuario no puede cambiar la contraseña -> 403
    await request(app)
      .patch(`/api/v1/usuarios/${userId}/password`)
      .set('Authorization', `Bearer ${tokenOtroPrestador}`)
      .send({
        passwordActual: 'claveInicial1',
        nuevaPassword: 'nuevaPassword1',
        confirmarPassword: 'nuevaPassword1',
      })
      .expect(403);

    // Nueva contraseña y confirmación distintas -> 400 (no consume intento de bloqueo)
    await request(app)
      .patch(`/api/v1/usuarios/${userId}/password`)
      .set('Authorization', `Bearer ${tokenPropio}`)
      .send({
        passwordActual: 'claveInicial1',
        nuevaPassword: 'nuevaPassword1',
        confirmarPassword: 'otraPassword2',
      })
      .expect(400);

    // Fallo 1 -> 401 (2 intentos restantes)
    const fallo1 = await request(app)
      .patch(`/api/v1/usuarios/${userId}/password`)
      .set('Authorization', `Bearer ${tokenPropio}`)
      .send({
        passwordActual: 'erronea1',
        nuevaPassword: 'nuevaPassword1',
        confirmarPassword: 'nuevaPassword1',
      })
      .expect(401);
    expect(fallo1.body.data.intentosRestantes).toBe(2);

    // Fallo 2 -> 401 (1 intento restante)
    const fallo2 = await request(app)
      .patch(`/api/v1/usuarios/${userId}/password`)
      .set('Authorization', `Bearer ${tokenPropio}`)
      .send({
        passwordActual: 'erronea2',
        nuevaPassword: 'nuevaPassword1',
        confirmarPassword: 'nuevaPassword1',
      })
      .expect(401);
    expect(fallo2.body.data.intentosRestantes).toBe(1);

    // Fallo 3 -> 423 Locked (bloqueo 30 minutos)
    const fallo3 = await request(app)
      .patch(`/api/v1/usuarios/${userId}/password`)
      .set('Authorization', `Bearer ${tokenPropio}`)
      .send({
        passwordActual: 'erronea3',
        nuevaPassword: 'nuevaPassword1',
        confirmarPassword: 'nuevaPassword1',
      })
      .expect(423);
    expect(fallo3.body.data.minutosRestantes).toBe(30);
    expect(fallo3.body.data.bloqueadoHasta).toBeTruthy();

    // Mientras está bloqueada, el login también responde 423
    await request(app)
      .post('/api/v1/auth/login')
      .send({ email: emailPrueba, password: 'claveInicial1' })
      .expect(423);

    // Mientras está bloqueada, no permite editar los datos de Mi Ficha Profesional (423)
    const prestadorId: number = registro.body.data.prestador.id;
    const resEdicionBloqueada = await request(app)
      .put(`/api/v1/prestadores/${prestadorId}`)
      .set('x-usuario-rol', 'PRESTADOR')
      .set('x-usuario-id', String(userId))
      .set('x-prestador-id', String(prestadorId))
      .send({ aniosExperiencia: 25 })
      .expect(423);
    expect(resEdicionBloqueada.body.codigo).toBe(423);

    // Confirmar que el perfil de usuario informa bloqueadoHasta para persistir el bloqueo en UI
    const resUsuario = await request(app)
      .get(`/api/v1/usuarios/${userId}`)
      .set('Authorization', `Bearer ${tokenPropio}`)
      .expect(200);
    expect(resUsuario.body.data.bloqueadoHasta).toBeTruthy();

    // Limpieza del prestador creado para no alterar conteo global de prestadores
    await request(app)
      .delete(`/api/v1/prestadores/${prestadorId}`)
      .set('x-usuario-rol', 'ADMIN')
      .expect(200);
  });

  it('PATCH /api/v1/usuarios/:id/password actualiza la contraseña cuando todos los datos son válidos', async () => {
    const emailOk = `prestador.cambio.${Date.now()}@example.com`;
    const registro = await request(app)
      .post('/api/v1/usuarios')
      .send({
        nombre: 'Laura',
        apellido: 'Clave',
        email: emailOk,
        password: 'passwordVieja1',
        preguntaSecreta: '¿Ciudad?',
        respuestaSecreta: 'Rosario',
        esPrestador: true,
        especialidad: 'Electricidad',
      })
      .expect(201);

    const userId: number = registro.body.data.usuario.id;
    const tokenUsuario = jwtServiceSingleton.firmarToken({
      id: userId,
      email: emailOk,
      rol: 'PRESTADOR',
      prestadorId: registro.body.data.prestador.id,
    });

    await request(app)
      .patch(`/api/v1/usuarios/${userId}/password`)
      .set('Authorization', `Bearer ${tokenUsuario}`)
      .send({
        passwordActual: 'passwordVieja1',
        nuevaPassword: 'passwordNueva2',
        confirmarPassword: 'passwordNueva2',
      })
      .expect(200);

    await request(app)
      .post('/api/v1/auth/login')
      .send({ email: emailOk, password: 'passwordVieja1' })
      .expect(401);

    await request(app)
      .post('/api/v1/auth/login')
      .send({ email: emailOk, password: 'passwordNueva2' })
      .expect(200);

    // Limpieza del prestador temporal creado
    const prestadorIdOk: number = registro.body.data.prestador.id;
    await request(app)
      .delete(`/api/v1/prestadores/${prestadorIdOk}`)
      .set('x-usuario-rol', 'ADMIN')
      .expect(200);
  });

  it('Alta de prestador desde ADMIN solicita email, genera contraseña segura aleatoria, la envía por correo y obliga a cambiarla al iniciar sesión', async () => {
    const emailPro = `alta.admin.${Date.now()}@example.com`;

    // ADMIN sin email -> 400
    await request(app)
      .post('/api/v1/prestadores')
      .set('x-usuario-rol', 'ADMIN')
      .send({
        nombre: 'Ignacio',
        apellido: 'Paz',
        categoriaId: 1,
        aniosExperiencia: 8,
        acercaDe: 'Plomero matriculado',
        ofreceGarantia: true,
        telefono: { codPais: '+54', codArea: '351', nroTelefono: '4123456' },
      })
      .expect(400);

    // ADMIN con email válido -> 201 + cuenta PRESTADOR + envío de correo con contraseña temporal
    const altaRes = await request(app)
      .post('/api/v1/prestadores')
      .set('x-usuario-rol', 'ADMIN')
      .send({
        nombre: 'Ignacio',
        apellido: 'Paz',
        email: emailPro,
        categoriaId: 1,
        provincia: 'Córdoba',
        localidad: 'Córdoba Capital',
        aniosExperiencia: 8,
        acercaDe: 'Plomero matriculado',
        ofreceGarantia: true,
        telefono: { codPais: '+54', codArea: '351', nroTelefono: '4123456' },
      })
      .expect(201);

    const prestadorId: number = altaRes.body.datos.id;
    expect(altaRes.body.credenciales).toMatchObject({
      email: emailPro,
      enviado: true,
      debeCambiarPassword: true,
    });

    // Correo duplicado -> 409 Conflict
    await request(app)
      .post('/api/v1/prestadores')
      .set('x-usuario-rol', 'ADMIN')
      .send({
        nombre: 'Otro',
        apellido: 'Pro',
        email: emailPro,
        categoriaId: 2,
        aniosExperiencia: 2,
        acercaDe: 'Test duplicado',
        ofreceGarantia: false,
        telefono: { codPais: '+54', codArea: '11', nroTelefono: '40009999' },
      })
      .expect(409);

    // Verificar correo enviado con contraseña segura aleatoria
    const correoEnviado = emailServiceSingleton.obtenerUltimoCorreoPara(emailPro);
    expect(correoEnviado).toBeDefined();
    const passwordTemporal = correoEnviado!.passwordTemporal;
    expect(passwordTemporal.length).toBeGreaterThanOrEqual(12);

    // Login con la contraseña temporal -> exige cambio obligatorio (debeCambiarPassword: true)
    const loginTemporal = await iniciarSesionConOtp(emailPro, passwordTemporal);

    expect(loginTemporal.body.data.usuario.debeCambiarPassword).toBe(true);
    expect(loginTemporal.body.data.usuario.prestadorId).toBe(prestadorId);
    const usuarioId: number = loginTemporal.body.data.usuario.id;
    const tokenTemporal: string = loginTemporal.body.data.token;

    // Antes de cambiar la contraseña temporal no puede editar su ficha -> 403
    await request(app)
      .put(`/api/v1/prestadores/${prestadorId}`)
      .set('x-usuario-rol', 'PRESTADOR')
      .set('x-usuario-id', String(usuarioId))
      .set('x-prestador-id', String(prestadorId))
      .send({ aniosExperiencia: 9 })
      .expect(403);

    // Intentar cambiar la contraseña temporal sin definir pregunta/respuesta secreta -> 400
    await request(app)
      .patch(`/api/v1/usuarios/${usuarioId}/password`)
      .set('Authorization', `Bearer ${tokenTemporal}`)
      .send({
        passwordActual: passwordTemporal,
        nuevaPassword: 'MiClaveDefinitiva#2026',
        confirmarPassword: 'MiClaveDefinitiva#2026',
      })
      .expect(400);

    // Cambia obligatoriamente su contraseña e ingresa pregunta y respuesta secreta
    await request(app)
      .patch(`/api/v1/usuarios/${usuarioId}/password`)
      .set('Authorization', `Bearer ${tokenTemporal}`)
      .send({
        passwordActual: passwordTemporal,
        nuevaPassword: 'MiClaveDefinitiva#2026',
        confirmarPassword: 'MiClaveDefinitiva#2026',
        preguntaSecreta: '¿Ciudad de nacimiento?',
        respuestaSecreta: 'Córdoba',
      })
      .expect(200);

    // Re-login con nueva clave -> debeCambiarPassword: false y ficha habilitada
    const loginDefinitivo = await iniciarSesionConOtp(
      emailPro,
      'MiClaveDefinitiva#2026'
    );
    expect(loginDefinitivo.body.data.usuario.debeCambiarPassword).toBe(false);

    await request(app)
      .put(`/api/v1/prestadores/${prestadorId}`)
      .set('x-usuario-rol', 'PRESTADOR')
      .set('x-usuario-id', String(usuarioId))
      .set('x-prestador-id', String(prestadorId))
      .send({ aniosExperiencia: 9 })
      .expect(200);

    // Limpieza del prestador creado
    await request(app)
      .delete(`/api/v1/prestadores/${prestadorId}`)
      .set('x-usuario-rol', 'ADMIN')
      .expect(200);
  });

  it('POST /api/v1/auth/login devuelve 503 si falla el envío del correo OTP', async () => {
    vi.spyOn(emailServiceSingleton, 'enviarCodigoOtp').mockRejectedValueOnce(
      new Error('SMTP no disponible')
    );

    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'bruna@example.com', password: '123456' })
      .expect(503);

    expect(res.body).toHaveProperty('code', 503);
    expect(res.body.data).toBeNull();
  });

  it('POST /api/v1/auth/verificar-otp marca emailVerificado, responde 423 si está bloqueada y responde error genérico ante usuario inexistente o sin código', async () => {
    const emailVerif = `otp.verif.${Date.now()}@example.com`;
    const registro = await request(app)
      .post('/api/v1/usuarios')
      .send({
        nombre: 'Sofía',
        apellido: 'Otp',
        email: emailVerif,
        password: 'claveValida123',
        preguntaSecreta: '¿Mascota?',
        respuestaSecreta: 'Milo',
        esPrestador: false,
      })
      .expect(201);

    const usuarioId: number = registro.body.data.usuario.id;

    // Usuario existente sin OTP pendiente y usuario inexistente -> mismo error genérico 401
    const resSinCodigo = await request(app)
      .post('/api/v1/auth/verificar-otp')
      .send({ email: emailVerif, codigo: '123456', proposito: 'LOGIN' })
      .expect(401);

    const resInexistente = await request(app)
      .post('/api/v1/auth/verificar-otp')
      .send({
        email: 'no.existe.otp@example.com',
        codigo: '123456',
        proposito: 'LOGIN',
      })
      .expect(401);

    expect(resSinCodigo.body.msg).toBe(resInexistente.body.msg);

    // Flujo completo login -> verificar-otp -> marca emailVerificado = true
    const sesionVerif = await iniciarSesionConOtp(emailVerif, 'claveValida123');
    const tokenVerif: string = sesionVerif.body.data.token;
    const perfil = await request(app)
      .get(`/api/v1/usuarios/${usuarioId}`)
      .set('Authorization', `Bearer ${tokenVerif}`)
      .expect(200);
    expect(perfil.body.data.emailVerificado).toBe(true);

    // Bloquear la cuenta con 3 fallos de contraseña actual -> verificar-otp responde 423
    for (let i = 0; i < 3; i++) {
      await request(app)
        .patch(`/api/v1/usuarios/${usuarioId}/password`)
        .set('Authorization', `Bearer ${tokenVerif}`)
        .send({
          passwordActual: `erronea-${i}`,
          nuevaPassword: 'otraPassword123',
          confirmarPassword: 'otraPassword123',
        });
    }

    await request(app)
      .post('/api/v1/auth/verificar-otp')
      .send({ email: emailVerif, codigo: '123456', proposito: 'LOGIN' })
      .expect(423);
  });

  it('POST /api/v1/auth/reenviar-otp no inicia login sin contraseña, devuelve mensaje genérico sin código activo y aplica espera de 60s (429)', async () => {
    const emailReenvio = `otp.reenvio.${Date.now()}@example.com`;
    await request(app)
      .post('/api/v1/usuarios')
      .send({
        nombre: 'Diego',
        apellido: 'Reenvio',
        email: emailReenvio,
        password: 'claveValida123',
        preguntaSecreta: '¿Ciudad?',
        respuestaSecreta: 'Salta',
        esPrestador: false,
      })
      .expect(201);

    const spyCorreo = vi.spyOn(emailServiceSingleton, 'enviarCodigoOtp');

    // Sin haber hecho login (sin OTP previo) -> 200 genérico y NO envía correo
    const resSinPrevio = await request(app)
      .post('/api/v1/auth/reenviar-otp')
      .send({ email: emailReenvio, proposito: 'LOGIN' })
      .expect(200);

    // Usuario inexistente -> mismo mensaje genérico y NO envía correo
    const resInexistente = await request(app)
      .post('/api/v1/auth/reenviar-otp')
      .send({ email: 'fantasma.otp@example.com', proposito: 'LOGIN' })
      .expect(200);

    expect(resSinPrevio.body.msg).toBe(resInexistente.body.msg);
    expect(spyCorreo).not.toHaveBeenCalled();

    // Tras login válido -> reenviar inmediatamente antes de 60s responde 429
    await request(app)
      .post('/api/v1/auth/login')
      .send({ email: emailReenvio, password: 'claveValida123' })
      .expect(200);

    const res429 = await request(app)
      .post('/api/v1/auth/reenviar-otp')
      .send({ email: emailReenvio, proposito: 'LOGIN' })
      .expect(429);

    expect(res429.body.code).toBe(429);
    expect(res429.body.data.segundosRestantes).toBeGreaterThan(0);
  });

  it('POST /api/v1/usuarios crea Usuario con emailVerificado false, envía OTP REGISTRO y verificar-otp REGISTRO emite JWT y verifica el correo', async () => {
    const emailRegistro = `registro.otp.usuario.${Date.now()}@example.com`;
    let codigoRegistro = '';
    const spyCorreo = simularEnvioOtp((codigo) => {
      codigoRegistro = codigo;
    });
    spyCorreo.mockClear();

    let registro;
    try {
      registro = await request(app)
        .post('/api/v1/usuarios')
        .send({
          nombre: 'Lucía',
          apellido: 'Registro',
          email: emailRegistro,
          password: 'claveValida123',
          preguntaSecreta: '¿Mascota?',
          respuestaSecreta: 'Toby',
          esPrestador: false,
        })
        .expect(201);

      expect(spyCorreo).toHaveBeenCalledTimes(1);
      expect(spyCorreo).toHaveBeenCalledWith(
        expect.objectContaining({
          destinatario: emailRegistro,
          proposito: 'REGISTRO',
        })
      );
    } finally {
      spyCorreo.mockRestore();
    }

    expect(registro.body.code).toBe(201);
    expect(registro.body.data).toMatchObject({
      prestador: null,
      requiereOtp: true,
      proposito: 'REGISTRO',
      correoEnviado: true,
    });
    expect(registro.body.data.usuario.emailVerificado).toBe(false);
    expect(codigoRegistro).toMatch(/^\d{6}$/);

    const usuarioId: number = registro.body.data.usuario.id;

    const verif = await request(app)
      .post('/api/v1/auth/verificar-otp')
      .send({
        email: emailRegistro,
        codigo: codigoRegistro,
        proposito: 'REGISTRO',
      })
      .expect(200);

    expect(verif.body.data).toHaveProperty('token');
    expect(verif.body.data.usuario).toMatchObject({
      id: usuarioId,
      email: emailRegistro,
      rol: 'USUARIO',
    });

    const perfil = await request(app)
      .get(`/api/v1/usuarios/${usuarioId}`)
      .set('Authorization', `Bearer ${verif.body.data.token}`)
      .expect(200);
    expect(perfil.body.data.emailVerificado).toBe(true);
  });

  it('POST /api/v1/usuarios crea Prestador con emailVerificado false y permite verificar su cuenta con OTP REGISTRO', async () => {
    const emailPrestador = `registro.otp.prestador.${Date.now()}@example.com`;
    let codigoRegistro = '';
    const spyCorreo = simularEnvioOtp((codigo) => {
      codigoRegistro = codigo;
    });
    spyCorreo.mockClear();

    let registro;
    try {
      registro = await request(app)
        .post('/api/v1/usuarios')
        .send({
          nombre: 'Federico',
          apellido: 'Oficio',
          email: emailPrestador,
          password: 'claveValida123',
          preguntaSecreta: '¿Ciudad?',
          respuestaSecreta: 'Mendoza',
          esPrestador: true,
          especialidad: 'Plomería',
        })
        .expect(201);

      expect(spyCorreo).toHaveBeenCalledTimes(1);
      expect(spyCorreo).toHaveBeenCalledWith(
        expect.objectContaining({
          destinatario: emailPrestador,
          proposito: 'REGISTRO',
        })
      );
    } finally {
      spyCorreo.mockRestore();
    }

    expect(registro.body.data.usuario.rol).toBe('PRESTADOR');
    expect(registro.body.data.usuario.emailVerificado).toBe(false);
    expect(registro.body.data.prestador).toBeTruthy();
    expect(registro.body.data.requiereOtp).toBe(true);
    expect(registro.body.data.proposito).toBe('REGISTRO');
    expect(registro.body.data.correoEnviado).toBe(true);

    const prestadorId: number = registro.body.data.prestador.id;

    const verif = await request(app)
      .post('/api/v1/auth/verificar-otp')
      .send({
        email: emailPrestador,
        codigo: codigoRegistro,
        proposito: 'REGISTRO',
      })
      .expect(200);

    expect(verif.body.data).toHaveProperty('token');
    expect(verif.body.data.usuario).toMatchObject({
      email: emailPrestador,
      rol: 'PRESTADOR',
      prestadorId,
    });

    await request(app)
      .delete(`/api/v1/prestadores/${prestadorId}`)
      .set('x-usuario-rol', 'ADMIN')
      .expect(200);
  });

  it('POST /api/v1/usuarios no pierde el alta si falla el envío de correo y responde 201 con correoEnviado false', async () => {
    const emailFallo = `registro.otp.fallo.${Date.now()}@example.com`;
    const spyCorreo = vi
      .spyOn(emailServiceSingleton, 'enviarCodigoOtp')
      .mockRejectedValueOnce(new Error('SMTP caído'));
    spyCorreo.mockClear();

    let registro;
    try {
      registro = await request(app)
        .post('/api/v1/usuarios')
        .send({
          nombre: 'Camila',
          apellido: 'SinCorreo',
          email: emailFallo,
          password: 'claveValida123',
          preguntaSecreta: '¿Mascota?',
          respuestaSecreta: 'Luna',
          esPrestador: false,
        })
        .expect(201);

      expect(spyCorreo).toHaveBeenCalledTimes(1);
    } finally {
      spyCorreo.mockRestore();
    }

    expect(registro.body.data).toMatchObject({
      prestador: null,
      requiereOtp: true,
      proposito: 'REGISTRO',
      correoEnviado: false,
    });
    expect(registro.body.data.usuario.emailVerificado).toBe(false);

    const usuarioId: number = registro.body.data.usuario.id;
    const tokenAdmin = jwtServiceSingleton.firmarToken({
      id: 1,
      email: 'bruna@example.com',
      rol: 'ADMIN',
    });
    const perfil = await request(app)
      .get(`/api/v1/usuarios/${usuarioId}`)
      .set('Authorization', `Bearer ${tokenAdmin}`)
      .expect(200);
    expect(perfil.body.data.email).toBe(emailFallo);
    expect(perfil.body.data.emailVerificado).toBe(false);
  });
});