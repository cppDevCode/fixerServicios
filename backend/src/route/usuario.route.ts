import { Router } from 'express';
import { UsuarioController } from '../controller/usuario.controller';
import {
    autenticarJWT,
    autorizarAdminOPropioUsuario,
    autorizarRoles,
    autorizarSoloPropioUsuario,
} from '../middlewares/autorizacion.middleware';
import { verificarRecaptcha } from '../middlewares/recaptcha.middleware';

const router = Router();
const controller = new UsuarioController();

// Rutas de Autenticación
router.post('/auth/login', verificarRecaptcha, controller.login);
router.post('/auth/verificar-otp', controller.verificarOtp);
router.post('/auth/reenviar-otp', controller.reenviarOtp);
router.post('/auth/recuperar-password', controller.recuperarPassword);
router.post('/auth/restablecer-password', controller.restablecerPassword);
// Rutas de Usuarios
router.get(
    '/usuarios',
    autenticarJWT,
    autorizarRoles('ADMIN'),
    controller.getAll
);
router.get(
    '/usuarios/:id',
    autenticarJWT,
    autorizarAdminOPropioUsuario,
    controller.getById
);
router.post('/usuarios', verificarRecaptcha, controller.create);
router.patch(
    '/usuarios/:id',
    autenticarJWT,
    autorizarAdminOPropioUsuario,
    controller.update
);
router.patch(
    '/usuarios/:id/password',
    autenticarJWT,
    autorizarSoloPropioUsuario,
    controller.cambiarPasswordAutenticado
);

export default router;