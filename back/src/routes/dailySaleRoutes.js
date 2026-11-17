import {Router} from 'express';
import logs from '../config/logger.js';
import {body,param,query} from 'express-validator';
import {requireAuth,requireRoles} from '../middleware/auth.js';
import {validate} from '../middleware/validation.js';
import {asyncHandler} from '../utils/asyncHandler.js';
import * as c from '../controllers/dailySaleController.js';

const r=Router();
r.use(requireAuth,requireRoles('MASTER_ADMIN','ADMIN','CANTEEN_MANAGER'));
r.get('/',[query('from').optional().isISO8601().withMessage('from must be a valid date'),query('to').optional().isISO8601().withMessage('to must be a valid date'),validate],asyncHandler(c.list));
r.get('/:id',[param('id').isUUID().withMessage('Invalid daily sale id'),validate],asyncHandler(c.getOne));

// Entry rows support multiple rates per category. All money is integer paisa.
const rules=[
 body('saleDate').isISO8601({strict:true}).withMessage('Sale date must be YYYY-MM-DD'),
 body('notes').optional({nullable:true}).isString().isLength({max:500}).withMessage('Notes cannot exceed 500 characters'),
 body().custom(value=>{
   logs.info('Validating daily sales payload');
   if(Array.isArray(value?.categories)&&value.categories.length>0)return true;
   if(Array.isArray(value?.entries)&&value.entries.length>0)return true;
   logs.error('Daily sales payload has no rows');
   throw new Error('Send at least one sales row in categories or entries');
 }),
 body('categories').optional().isArray({min:1}).withMessage('categories must contain at least one row'),
 body('categories.*.category').optional().isIn(['Breakfast','Lunch','Snacks','Dinner','Extra Food','Other']).withMessage('Invalid legacy sales category'),
 body('categories.*.cashAmount').optional({nullable:true}).isFloat({min:0}).withMessage('Cash amount must be zero or greater'),
 body('categories.*.billToCompanyAmount').optional({nullable:true}).isFloat({min:0}).withMessage('Bill-to-Company amount must be zero or greater'),
 body('categories.*.couponRate').optional({nullable:true,checkFalsy:true}).isFloat({min:0}).withMessage('Coupon rate must be zero or greater'),
 body('categories.*.couponQuantity').optional({nullable:true,checkFalsy:true}).isFloat({min:0}).withMessage('Coupon quantity must be zero or greater'),
 body('entries').optional().isArray({min:1}).withMessage('entries must contain at least one row'),
 body('entries.*.foodId').optional({nullable:true,checkFalsy:true}).isUUID().withMessage('Food menu item id must be valid'),
 body('entries.*.channel').optional().isIn(['CASH','UPI','BILL_TO_COMPANY','STC','OTHER']).withMessage('Channel must be CASH, UPI, BILL_TO_COMPANY, STC or OTHER'),
 body('entries.*.category').optional().isString().trim().isLength({min:1,max:80}).withMessage('Entry category is required'),
 body('entries.*.amount').optional().isFloat({min:0}).withMessage('Entry amount must be zero or greater'),
 body('entries.*.quantity').optional({nullable:true,checkFalsy:true}).isFloat({min:0}).withMessage('Entry quantity must be zero or greater'),
 body('entries.*.rate').optional({nullable:true,checkFalsy:true}).isFloat({min:0}).withMessage('Entry rate must be zero or greater'),
 validate
];
r.post('/',rules,asyncHandler(c.create));
r.put('/:id',[param('id').isUUID().withMessage('Invalid daily sale id'),...rules],asyncHandler(c.update));
export default r;
