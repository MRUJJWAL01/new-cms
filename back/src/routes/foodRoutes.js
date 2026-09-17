import { Router } from 'express';
import { body, param } from 'express-validator';
import { asyncHandler } from '../utils/asyncHandler.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { validate } from '../middleware/validation.js';
import * as controller from '../controllers/foodController.js';

const router = Router();
const id = param('id').isUUID();
const fields = [
  body('name').isString().trim().isLength({ min: 2, max: 120 }),
  body('description').optional().isString().trim().isLength({ max: 500 }),
  body('price').isFloat({ min: 0, max: 100000 }),
  body('image').optional().isString().trim().isLength({ max: 500 }),
  body('category').isUUID(),
  body('status').optional().isIn(['ACTIVE', 'INACTIVE'])
];

router.use(requireAuth);
router.get('/', asyncHandler(controller.list));
router.get('/:id', [id], validate, asyncHandler(controller.getOne));
router.post('/', requireRoles('MASTER_ADMIN', 'ADMIN', 'CANTEEN_MANAGER'), fields, validate, asyncHandler(controller.create));
router.put('/:id', requireRoles('MASTER_ADMIN', 'ADMIN', 'CANTEEN_MANAGER'), [id, ...fields], validate, asyncHandler(controller.update));
router.delete('/:id', requireRoles('MASTER_ADMIN', 'ADMIN', 'CANTEEN_MANAGER'), [id], validate, asyncHandler(controller.remove));
export default router;

