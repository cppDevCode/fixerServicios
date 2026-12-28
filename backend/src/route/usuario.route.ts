import { Router } from 'express';
import { UsuarioController } from '../controller/usuario.controller';
import { verificarPermisoAdminUsuarios } from '../middlewares/autorizacion.middleware';
import { verificarRecaptcha } from '../middlewares/recaptcha.middleware';

const router = Router();
const controller = new UsuarioController();

// Rutas de Autenticación
router.post('/auth/login', verificarRecaptcha, controller.login);
router.post('/auth/verificar-otp', controller.verificarOtp);
router.post('/auth/reenviar-otp', controller.reenviarOtp);
router.post('/auth/pregunta-secreta', controller.getPreguntaSecreta);
router.post('/auth/recuperar-password', controller.recuperarPassword);
router.post('/auth/restablecer-password', controller.restablecerPassword);
router.post('/auth/cambiar-password', controller.cambiarPassword);
// Rutas de Usuarios 
router.get('/usuarios', verificarPermisoAdminUsuarios, controller.getAll);
router.get('/usuarios/:id', controller.getById);
router.post('/usuarios', verificarRecaptcha, controller.create);
router.patch('/usuarios/:id', controller.update);
router.patch('/usuarios/:id/password', controller.cambiarPasswordAutenticado);

export default router;