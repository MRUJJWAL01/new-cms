import {Router} from 'express';
import {body,header,param} from 'express-validator';
import {requirePermission,requireRoles} from '../middleware/auth.js';
import {validate} from '../middleware/validation.js';
import {asyncHandler} from '../utils/asyncHandler.js';
import {ACCESS_PERMISSION_KEYS} from '../common/constants/access-control.constants.js';
import * as controller from '../controllers/vendorPaymentController.js';

const router=Router();
router.use(requireRoles('MASTER_ADMIN','ADMIN','CANTEEN_MANAGER'));
router.get('/outstanding',requirePermission(ACCESS_PERMISSION_KEYS.VENDOR_PAYMENTS_VIEW),asyncHandler(controller.outstanding));
router.get('/suppliers/:supplierId/purchases',requirePermission(ACCESS_PERMISSION_KEYS.VENDOR_PAYMENTS_VIEW),[param('supplierId').isUUID(),validate],asyncHandler(controller.supplierPurchases));
router.get('/',requirePermission(ACCESS_PERMISSION_KEYS.VENDOR_PAYMENTS_VIEW),asyncHandler(controller.list));
router.get('/:paymentId',requirePermission(ACCESS_PERMISSION_KEYS.VENDOR_PAYMENTS_VIEW),[param('paymentId').isUUID(),validate],asyncHandler(controller.getOne));
router.post('/',requirePermission(ACCESS_PERMISSION_KEYS.VENDOR_PAYMENTS_CREATE),[header('Idempotency-Key').isString().isLength({min:16,max:128}),body('supplierId').isUUID(),body('paymentDate').isISO8601({strict:true}),body('mode').isIn(['CASH','UPI','BANK_TRANSFER','CARD','OTHER']),body('amountPaisa').isInt({gt:0}),body('reference').optional({values:'falsy'}).isString().trim().isLength({max:120}),body('notes').optional({values:'falsy'}).isString().trim().isLength({max:500}),body('allocations').isArray({min:1,max:200}),body('allocations.*.purchaseId').isUUID(),body('allocations.*.amountPaisa').isInt({gt:0}),validate],asyncHandler(controller.create));
router.post('/:paymentId/reversals',requirePermission(ACCESS_PERMISSION_KEYS.VENDOR_PAYMENTS_REVERSE),[header('Idempotency-Key').isString().isLength({min:16,max:128}),param('paymentId').isUUID(),body('reason').isString().trim().isLength({min:3,max:500}),validate],asyncHandler(controller.reverse));
export default router;
