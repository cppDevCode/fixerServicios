import { Router } from 'express';
import { CategoriaController } from '../controller/categoria.controller';
import { verificarPermisoAdminCategorias } from '../middlewares/autorizacion.middleware';

const router = Router();
const controller = new CategoriaController();

router.get('/', controller.listar);
router.get('/:id', controller.obtenerPorId);
router.post('/', verificarPermisoAdminCategorias, controller.crear);
router.put('/:id', verificarPermisoAdminCategorias, controller.actualizar);
router.put('/', verificarPermisoAdminCategorias, controller.actualizar);
router.delete('/', verificarPermisoAdminCategorias, controller.eliminar);
router.delete('/:id', verificarPermisoAdminCategorias, controller.eliminar);

export default router;
