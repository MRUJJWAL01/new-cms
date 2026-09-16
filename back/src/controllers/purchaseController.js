import {nextBusinessNumber} from '../utils/businessNumber.js';
import {lockInventoryFood,lockPurchase} from '../db/locks.js';
import {db} from '../config/db.js';
import {ApiError} from '../utils/apiError.js';
import {money as D} from '../utils/money.js';
import {legacy} from '../db/serialize.js';

const inc={supplier:{select:{id:true,name:true,company:true,phone:true}},items:{include:{food:{select:{id:true,name:true}}}}};
const out=x=>legacy(x,{supplier:'supplier',items:'items'});
const allowedTypes=new Set(['GROCERY','VEGETABLE','DAIRY','GAS','BAKERY','OTHER']);
const allowedModes=new Set(['CASH','UPI','BANK_TRANSFER','CREDIT','CARD','OTHER']);
const allowedPaymentStatuses=new Set(['PAID','UNPAID','PARTIALLY_PAID']);

export async function list(req,res){
  const where={canteenId:req.canteenId,...(req.query.supplier&&{supplierId:req.query.supplier}),...(req.query.status&&{status:req.query.status}),...(req.query.purchaseType&&{purchaseType:req.query.purchaseType}),...(req.query.paymentStatus&&{paymentStatus:req.query.paymentStatus})};
  if(req.query.from||req.query.to)where.purchaseDate={...(req.query.from&&{gte:new Date(req.query.from)}),...(req.query.to&&{lte:new Date(`${req.query.to}T23:59:59.999Z`)})};
  res.json({success:true,data:{purchases:(await db.purchase.findMany({where,include:inc,orderBy:{purchaseDate:'desc'}})).map(out)}});
}
export async function getOne(req,res){const x=await db.purchase.findFirst({where:{id:req.params.id,canteenId:req.canteenId},include:inc});if(!x)throw new ApiError(404,'Purchase not found');res.json({success:true,data:{purchase:out(x)}})}

export async function create(req,res){
  const {supplier,items,tax=0,otherCharges=0,discount=0,invoiceNo='',purchaseDate,invoiceDate,purchaseType='OTHER',paymentMode='CREDIT',paymentStatus='UNPAID',paidAmount=0,dueDate,notes=''}=req.body;
  if(!await db.supplier.findFirst({where:{id:supplier,status:'ACTIVE'}}))throw new ApiError(400,'Active supplier not found');
  if(!items?.length)throw new ApiError(400,'Add at least one purchase item');
  if(!allowedTypes.has(purchaseType)||!allowedModes.has(paymentMode)||!allowedPaymentStatuses.has(paymentStatus))throw new ApiError(400,'Invalid purchase or payment selection');
  const norm=items.map(i=>{const itemName=String(i.itemName||'').trim(),q=D(i.quantity),p=D(i.unitPrice);if(!itemName)throw new ApiError(400,'Item name is required');if(q.lte(0)||p.lt(0))throw new ApiError(400,'Quantity and rate must be valid');return {itemName:itemName.slice(0,160),batchNo:String(i.batchNo||'').trim().slice(0,80)||null,unit:String(i.unit||'Pcs').trim().slice(0,30)||'Pcs',quantity:q,unitPrice:p,total:q.mul(p),foodId:null}});
  const taxV=D(tax),chargesV=D(otherCharges),discountV=D(discount),paidV=D(paidAmount);
  if(taxV.lt(0)||chargesV.lt(0)||discountV.lt(0)||paidV.lt(0))throw new ApiError(400,'Amounts cannot be negative');
  const subtotal=norm.reduce((s,i)=>s.add(i.total),D(0));
  const total=subtotal.add(taxV).add(chargesV).sub(discountV);
  if(total.lt(0))throw new ApiError(400,'Discount cannot be greater than the purchase amount');
  if(paidV.gt(total))throw new ApiError(400,'Paid amount cannot be greater than total');
  if(paymentStatus==='PAID'&&!paidV.eq(total))throw new ApiError(400,'For Paid status, paid amount must equal total');
  if(paymentStatus==='UNPAID'&&!paidV.eq(0))throw new ApiError(400,'For Unpaid status, paid amount must be 0');
  if(paymentStatus==='PARTIALLY_PAID'&&(paidV.lte(0)||paidV.gte(total)))throw new ApiError(400,'For Partially Paid, paid amount must be between 0 and total');
  const p=await db.$transaction(async tx=>{
    const purchaseNo=await nextBusinessNumber(tx,'purchase');
    const x=await tx.purchase.create({data:{purchaseNo,supplierId:supplier,canteenId:req.canteenId,subtotal,tax:taxV,otherCharges:chargesV,discount:discountV,total,invoiceNo,purchaseDate:purchaseDate?new Date(purchaseDate):undefined,invoiceDate:invoiceDate?new Date(invoiceDate):null,purchaseType,paymentMode,paymentStatus,paidAmount:paidV,dueDate:dueDate?new Date(dueDate):null,notes,createdById:req.user.id,items:{create:norm}}});
    return tx.purchase.findUnique({where:{id:x.id},include:inc});
  });
  res.status(201).json({success:true,message:'Purchase saved successfully',data:{purchase:out(p)}});
}

export async function cancel(req,res){
 const p=await db.$transaction(async tx=>{await lockPurchase(tx,req.params.id);const x=await tx.purchase.findFirst({where:{id:req.params.id,canteenId:req.canteenId},include:{items:true}});if(!x)throw new ApiError(404,'Purchase not found');if(x.status==='CANCELLED')throw new ApiError(409,'Purchase is already cancelled');
 // Historical food-linked purchases may have posted finished-food inventory; reverse only those legacy lines.
 for(const i of x.items.filter(i=>i.foodId)){await lockInventoryFood(tx,i.foodId);const inv=await tx.inventory.findUnique({where:{foodId:i.foodId}});if(!inv||D(inv.quantity).lt(i.quantity))throw new ApiError(409,`Cannot cancel purchase; linked stock has already been used`);const next=D(inv.quantity).sub(i.quantity);await tx.inventory.update({where:{foodId:i.foodId},data:{quantity:next,lastUpdatedById:req.user.id,updatedAtStock:new Date()}});await tx.stockLedger.create({data:{foodId:i.foodId,type:'RETURN',quantity:D(i.quantity).neg(),balanceAfter:next,referenceType:'PURCHASE',referenceId:x.id,note:`Reversal ${x.purchaseNo}`,createdById:req.user.id}})}
 await tx.purchase.update({where:{id:x.id},data:{status:'CANCELLED',cancelledAt:new Date(),cancelledById:req.user.id}});return tx.purchase.findUnique({where:{id:x.id},include:inc})});res.json({success:true,message:'Purchase cancelled',data:{purchase:out(p)}})}
