import {Router} from 'express';
import {body,param} from 'express-validator';
import {ACCESS_PERMISSION_KEYS} from '../common/constants/access-control.constants.js';
import {requireAuth,requirePermission,requireRoles} from '../middleware/auth.js';
import {validate} from '../middleware/validation.js';
import {asyncHandler} from '../utils/asyncHandler.js';
import * as controller from '../controllers/purchaseController.js';

const purchaseValidation=[
 body('supplier').isUUID(),
 body('items').isArray({min:1,max:100}),
 body('items.*.stockItem').optional({values:'falsy'}).isUUID(),
 body('items.*.newStockItem').optional().isObject(),
 body('items.*.newStockItem.name').optional().isString().trim().isLength({min:2,max:120}),
 body('items.*.newStockItem.baseUnit').optional().isIn(['mg','g','kg','ml','l','pcs','dozen']),
 body('items.*.newStockItem.category').optional().isIn(['GROCERY','VEGETABLE','SPICE','OIL_FAT','DISPOSABLE','HOUSEKEEPING','OTHER']),
 body('items.*.quantity').isFloat({gt:0}),
 body('items.*.unit').isIn(['mg','g','kg','ml','l','pcs','dozen']),
 body('items.*.rate').isFloat({min:0}),
 body('items.*.batchNo').optional({values:'falsy'}).isString().trim().isLength({max:80}),
 body('items.*.expiryDate').optional({values:'falsy'}).isISO8601(),
 body('tax').optional().isFloat({min:0}),
 body('otherCharges').optional().isFloat({min:0}),
 body('discount').optional().isFloat({min:0}),
 body('invoiceNo').optional({values:'falsy'}).isString().trim().isLength({max:80}),
 body('invoiceDate').optional({values:'falsy'}).isISO8601(),
 body('purchaseDate').optional().isISO8601(),
 body('purchaseType').optional().isIn(['GROCERY','VEGETABLE','KITCHEN_RESOURCE','HOUSEKEEPING','OTHER']),
 body('payments').optional().isArray({max:20}),
 body('payments.*.mode').optional().isIn(['CASH','UPI','BANK_TRANSFER','CARD','OTHER']),
 body('payments.*.amount').optional().isFloat({gt:0}),
 body('payments.*.reference').optional({values:'falsy'}).isString().trim().isLength({max:120}),
 body('dueDate').optional({values:'falsy'}).isISO8601(),
 body('notes').optional({values:'falsy'}).isString().trim().isLength({max:500}),
 body('batchNo').optional({values:'falsy'}).isString().trim().isLength({max:80})
];

const router=Router();
router.use(requireAuth);
router.get('/',asyncHandler(controller.list));
router.get('/:id',[param('id').isUUID()],validate,asyncHandler(controller.getOne));
router.put('/:id',requirePermission(ACCESS_PERMISSION_KEYS.PURCHASES_UPDATE),[param('id').isUUID(),...purchaseValidation],validate,asyncHandler(controller.update));
router.patch('/:id/cancel',[param('id').isUUID()],validate,requireRoles('MASTER_ADMIN','ADMIN','CANTEEN_MANAGER'),asyncHandler(controller.cancel));
router.post('/',requireRoles('MASTER_ADMIN','ADMIN','CANTEEN_MANAGER'),purchaseValidation,validate,asyncHandler(controller.create));

export default router;
