import {Router} from 'express';
import {body,param,query} from 'express-validator';
import {requireAuth,requireRoles} from '../middleware/auth.js';
import {validate} from '../middleware/validation.js';
import {asyncHandler} from '../utils/asyncHandler.js';
import * as c from '../controllers/invoiceController.js';
const r=Router();
r.use(requireAuth);
r.get('/',[query('approvalStatus').optional().isIn(['PENDING','APPROVED','REJECTED']),validate],asyncHandler(c.list));
r.get('/order/:orderId',[param('orderId').isUUID(),validate],asyncHandler(c.byOrder));
r.post('/:id/approve',requireRoles('MASTER_ADMIN','ADMIN','CANTEEN_MANAGER'),[param('id').isUUID(),validate],asyncHandler(c.approve));
r.post('/:id/reject',requireRoles('MASTER_ADMIN','ADMIN','CANTEEN_MANAGER'),[param('id').isUUID(),body('reason').isString().trim().isLength({min:2,max:300}),validate],asyncHandler(c.reject));
r.get('/:id',[param('id').isUUID(),validate],asyncHandler(c.getOne));
export default r;

