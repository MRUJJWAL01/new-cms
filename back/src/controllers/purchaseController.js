import logs from '../config/logger.js';
import {nextBusinessNumber} from '../utils/businessNumber.js';
import {lockIngredientBatch,lockPurchase} from '../db/locks.js';
import {db} from '../config/db.js';
import {ApiError} from '../utils/apiError.js';
import {money as D} from '../utils/money.js';
import {legacy} from '../db/serialize.js';
import {convertUnit} from '../utils/unitConversion.js';
import {canonicalStockName,normalizeStockKey,stockCategory} from '../utils/stockMaster.js';
const inc={supplier:{select:{id:true,name:true,company:true,phone:true}},items:{include:{ingredient:{select:{id:true,name:true,baseUnit:true,category:true}},ingredientBatch:{select:{id:true,batchNo:true,expiryDate:true,quantity:true,unitCost:true,supplierId:true,purchaseReference:true}}}},payments:true};
const out=x=>legacy(x,{supplier:'supplier',items:'items'}); const clean=v=>String(v||'').trim().replace(/\s+/g,' ');
export async function list(req,res){const where={...(req.query.supplier&&{supplierId:req.query.supplier}),...(req.query.status&&{status:req.query.status})};if(req.query.from||req.query.to)where.purchaseDate={...(req.query.from&&{gte:new Date(req.query.from)}),...(req.query.to&&{lte:new Date(`${req.query.to}T23:59:59.999Z`)})};res.json({success:true,data:{purchases:(await db.purchase.findMany({where,include:inc,orderBy:{purchaseDate:'desc'}})).map(out)}})}
export async function getOne(req,res){const x=await db.purchase.findUnique({where:{id:req.params.id},include:inc});if(!x)throw new ApiError(404,'Purchase not found');res.json({success:true,data:{purchase:out(x)}})}
async function resolveIngredient(tx,item,canteenId){if(item.stockItem){const x=await tx.ingredient.findFirst({where:{id:item.stockItem,active:true}});if(!x)throw new ApiError(400,'One or more stock items are invalid');return x}const n=item.newStockItem;if(!n?.name||!n?.baseUnit)throw new ApiError(400,'Select an existing Stock Master item or provide a valid new item');const name=canonicalStockName(clean(n.name)),key=normalizeStockKey(name);const rows=await tx.$queryRaw`SELECT * FROM "Ingredient" WHERE "canteenId"=${canteenId}::uuid`;
 const existing=rows.find(x=>normalizeStockKey(canonicalStockName(x.name))===key);if(existing)return existing;
 return tx.ingredient.create({data:{name,baseUnit:n.baseUnit,category:n.category||stockCategory(name),active:true}})}
export async function create(req,res){
 try {
 logs.info({requestId:req.id,canteenId:req.canteenId},'Creating purchase');
 const {supplier,items,tax=0,otherCharges=0,discount=0,invoiceNo='',invoiceDate,purchaseDate,purchaseType='GROCERY',payments=[],dueDate,notes='',batchNo=''}=req.body;
 const purchaseBatchNo=clean(batchNo);
 if(purchaseBatchNo.length>80)throw new ApiError(400,'Batch / Lot must be 80 characters or fewer');
 if(!await db.supplier.findFirst({where:{id:supplier,status:'ACTIVE'}}))throw new ApiError(400,'Active supplier not found');
 if(!items?.length)throw new ApiError(400,'At least one purchase item is required');
 const taxV=D(tax),chargesV=D(otherCharges),discountV=D(discount);
 if(taxV.lt(0)||chargesV.lt(0)||discountV.lt(0))throw new ApiError(400,'Tax, other charges and discount cannot be negative');
 const allowed=new Set(['CASH','UPI','BANK_TRANSFER','CARD','OTHER']);
 const paymentRows=(payments||[]).filter(x=>Number(x?.amount)>0).map(x=>({mode:String(x.mode||'').trim().toUpperCase().replaceAll(' ','_'),amount:D(x.amount),reference:clean(x.reference)}));
 for(const pay of paymentRows)if(!allowed.has(pay.mode)||pay.amount.lte(0))throw new ApiError(400,'Each payment needs a valid mode and positive amount');
 const p=await db.$transaction(async tx=>{
  const resolved=[];
  for(const raw of items){const ing=await resolveIngredient(tx,raw,req.canteenId);let qty;try{qty=D(convertUnit(Number(raw.quantity),raw.unit,ing.baseUnit))}catch{throw new ApiError(400,`Invalid quantity/UOM for ${ing.name}`)}const rate=D(raw.rate);if(qty.lte(0)||rate.lt(0))throw new ApiError(400,'Purchase quantity must be positive and rate cannot be negative');resolved.push({raw,ing,qty,rate,total:D(raw.quantity).mul(rate)})}
  const subtotal=resolved.reduce((sum,i)=>sum.add(i.total),D(0)),beforeDiscount=subtotal.add(taxV).add(chargesV);if(discountV.gt(beforeDiscount))throw new ApiError(400,'Discount cannot exceed subtotal plus tax and other charges');
  const total=beforeDiscount.sub(discountV),paid=paymentRows.reduce((sum,x)=>sum.add(x.amount),D(0));if(paid.gt(total))throw new ApiError(400,'Payment allocations cannot exceed purchase total');
  const balanceDue=total.sub(paid),derived=paid.eq(total)?'PAID':paid.gt(0)?'PARTIALLY_PAID':'UNPAID';
  const purchaseNo=await nextBusinessNumber(tx,'purchase');
  const x=await tx.purchase.create({data:{purchaseNo,supplierId:supplier,subtotal,tax:taxV,otherCharges:chargesV,discount:discountV,total,balanceDue,invoiceNo:clean(invoiceNo)||null,invoiceDate:invoiceDate?new Date(invoiceDate):null,purchaseDate:purchaseDate?new Date(`${purchaseDate}T00:00:00`):undefined,purchaseType,paymentMethod:paymentRows.length===1?paymentRows[0].mode:null,paymentStatus:derived,amountPaid:paid,dueDate:dueDate?new Date(dueDate):null,notes:clean(notes),createdById:req.user.id}});
  for(const pay of paymentRows)await tx.purchasePayment.create({data:{purchaseId:x.id,mode:pay.mode,amount:pay.amount,reference:pay.reference||null,createdById:req.user.id}});
  let running={};
  for(const i of resolved){const itemBatchNo=clean(i.raw.batchNo)||purchaseBatchNo;const batch=await tx.ingredientBatch.create({data:{ingredientId:i.ing.id,batchNo:itemBatchNo||`PUR-${purchaseNo}-${i.ing.id.slice(0,6)}`,quantity:i.qty,unit:i.ing.baseUnit,unitCost:i.rate,receivedAt:purchaseDate?new Date(`${purchaseDate}T00:00:00`):new Date(),expiryDate:i.raw.expiryDate?new Date(i.raw.expiryDate):null,supplierId:supplier,purchaseReference:clean(invoiceNo)||purchaseNo,active:true}});await tx.purchaseItem.create({data:{purchaseId:x.id,ingredientId:i.ing.id,itemName:i.ing.name,quantity:i.qty,unit:i.ing.baseUnit,unitPrice:i.rate,total:i.total,batchNo:itemBatchNo||null,expiryDate:i.raw.expiryDate?new Date(i.raw.expiryDate):null,ingredientBatchId:batch.id}});if(running[i.ing.id]===undefined){const rows=await tx.$queryRaw`SELECT COALESCE(sum(quantity),0) AS balance FROM "IngredientBatch" WHERE "canteenId"=${req.canteenId}::uuid AND "ingredientId"=${i.ing.id}::uuid AND active=true`;running[i.ing.id]=D(rows[0]?.balance||0)}else running[i.ing.id]=running[i.ing.id].add(i.qty);await tx.ingredientLedger.create({data:{ingredientId:i.ing.id,batchId:batch.id,type:'PURCHASE',quantity:i.qty,unit:i.ing.baseUnit,balanceAfter:running[i.ing.id],referenceType:'PURCHASE',referenceId:x.id,note:`Purchase ${purchaseNo}${invoiceNo?` · Invoice ${clean(invoiceNo)}`:''}`,createdById:req.user.id,movementDate:purchaseDate||new Date().toISOString().slice(0,10)}})}
  return tx.purchase.findUnique({where:{id:x.id},include:inc})
 });
 logs.info({requestId:req.id,purchaseId:p.id},'Purchase created and stock received');
 res.status(201).json({success:true,message:'Purchase completed and kitchen stock received',data:{purchase:out(p)}})
 } catch(error) { logs.error({requestId:req.id,code:error.code,constraint:error.constraint},'Purchase creation failed');throw error; }
}
export async function update(req,res){
 try{
  logs.info({requestId:req.id,purchaseId:req.params.id,canteenId:req.canteenId},'Updating purchase');
  const {supplier,items,tax=0,otherCharges=0,discount=0,invoiceNo='',invoiceDate,purchaseDate,purchaseType='GROCERY',payments=[],dueDate,notes='',batchNo=''}=req.body;
  const purchaseBatchNo=clean(batchNo);
  if(purchaseBatchNo.length>80)throw new ApiError(400,'Batch / Lot must be 80 characters or fewer');
  if(!items?.length)throw new ApiError(400,'At least one purchase item is required');
  const taxV=D(tax),chargesV=D(otherCharges),discountV=D(discount);
  if(taxV.lt(0)||chargesV.lt(0)||discountV.lt(0))throw new ApiError(400,'Tax, other charges and discount cannot be negative');
  const allowed=new Set(['CASH','UPI','BANK_TRANSFER','CARD','OTHER']);
  const paymentRows=(payments||[]).filter(x=>Number(x?.amount)>0).map(x=>({mode:String(x.mode||'').trim().toUpperCase().replaceAll(' ','_'),amount:D(x.amount),reference:clean(x.reference)}));
  for(const pay of paymentRows)if(!allowed.has(pay.mode)||pay.amount.lte(0))throw new ApiError(400,'Each payment needs a valid mode and positive amount');
  const p=await db.$transaction(async tx=>{
   await lockPurchase(tx,req.params.id);
   const current=await tx.purchase.findUnique({where:{id:req.params.id},include:{items:true}});
   if(!current)throw new ApiError(404,'Purchase not found');
   if(current.status==='CANCELLED')throw new ApiError(409,'A cancelled purchase cannot be updated');
   if(!await tx.supplier.findFirst({where:{id:supplier,status:'ACTIVE'}}))throw new ApiError(400,'Active supplier not found');
   const allocations=await tx.$queryRawSql('SELECT id FROM "VendorPaymentAllocation" WHERE "purchaseId"=$1::uuid LIMIT 1',[current.id]);
   if(allocations.length)throw new ApiError(409,'A purchase with a vendor payment cannot be updated');

   const resolved=[];
   for(const raw of items){
    const ing=await resolveIngredient(tx,raw,req.canteenId);
    let qty;
    try{qty=D(convertUnit(Number(raw.quantity),raw.unit,ing.baseUnit))}catch{throw new ApiError(400,`Invalid quantity/UOM for ${ing.name}`)}
    const rate=D(raw.rate);
    if(qty.lte(0)||rate.lt(0))throw new ApiError(400,'Purchase quantity must be positive and rate cannot be negative');
    resolved.push({raw,ing,qty,rate,total:D(raw.quantity).mul(rate)});
   }
   const subtotal=resolved.reduce((sum,i)=>sum.add(i.total),D(0)),beforeDiscount=subtotal.add(taxV).add(chargesV);
   if(discountV.gt(beforeDiscount))throw new ApiError(400,'Discount cannot exceed subtotal plus tax and other charges');
   const total=beforeDiscount.sub(discountV),paid=paymentRows.reduce((sum,x)=>sum.add(x.amount),D(0));
   if(paid.gt(total))throw new ApiError(400,'Payment allocations cannot exceed purchase total');
   const balanceDue=total.sub(paid),derived=paid.eq(total)?'PAID':paid.gt(0)?'PARTIALLY_PAID':'UNPAID';

   for(const item of current.items){
    if(!item.ingredientId||!item.ingredientBatchId)throw new ApiError(409,'Legacy food purchase cannot be updated through the new Stock Master workflow');
    await lockIngredientBatch(tx,item.ingredientBatchId);
    const batch=await tx.ingredientBatch.findFirst({where:{id:item.ingredientBatchId,ingredientId:item.ingredientId}});
    const laterMovements=await tx.$queryRawSql(`SELECT id FROM "IngredientLedger" WHERE "canteenId"=$1::uuid AND "batchId"=$2::uuid AND NOT (type='PURCHASE' AND "referenceType"='PURCHASE' AND "referenceId"=$3::uuid) LIMIT 1`,[req.canteenId,item.ingredientBatchId,current.id]);
    if(!batch||!D(batch.quantity).eq(item.quantity)||laterMovements.length)throw new ApiError(409,'Cannot update purchase because received stock has already been consumed or adjusted');
   }

   for(const item of current.items){
    await tx.ingredientBatch.update({where:{id:item.ingredientBatchId},data:{quantity:D(0),active:false}});
    const rows=await tx.$queryRaw`SELECT COALESCE(sum(quantity),0) AS balance FROM "IngredientBatch" WHERE "canteenId"=${req.canteenId}::uuid AND "ingredientId"=${item.ingredientId}::uuid AND active=true`;
    await tx.ingredientLedger.create({data:{ingredientId:item.ingredientId,batchId:item.ingredientBatchId,type:'RETURN',quantity:D(item.quantity).neg(),unit:item.unit,balanceAfter:rows[0]?.balance||0,referenceType:'PURCHASE',referenceId:current.id,note:`Purchase update reversal ${current.purchaseNo}`,createdById:req.user.id,movementDate:new Date().toISOString().slice(0,10)}});
   }
   await tx.purchaseItem.deleteMany({where:{purchaseId:current.id}});
   await tx.purchasePayment.deleteMany({where:{purchaseId:current.id}});
   await tx.purchase.update({where:{id:current.id},data:{supplierId:supplier,subtotal,tax:taxV,otherCharges:chargesV,discount:discountV,total,balanceDue,invoiceNo:clean(invoiceNo)||null,invoiceDate:invoiceDate?new Date(invoiceDate):null,purchaseDate:purchaseDate?new Date(`${purchaseDate}T00:00:00`):current.purchaseDate,purchaseType,paymentMethod:paymentRows.length===1?paymentRows[0].mode:null,paymentStatus:derived,amountPaid:paid,dueDate:dueDate?new Date(dueDate):null,notes:clean(notes)}});
   for(const pay of paymentRows)await tx.purchasePayment.create({data:{purchaseId:current.id,mode:pay.mode,amount:pay.amount,reference:pay.reference||null,createdById:req.user.id}});

   let running={};
   for(const item of resolved){
    const itemBatchNo=clean(item.raw.batchNo)||purchaseBatchNo;
    const batch=await tx.ingredientBatch.create({data:{ingredientId:item.ing.id,batchNo:itemBatchNo||`PUR-${current.purchaseNo}-${item.ing.id.slice(0,6)}`,quantity:item.qty,unit:item.ing.baseUnit,unitCost:item.rate,receivedAt:purchaseDate?new Date(`${purchaseDate}T00:00:00`):current.purchaseDate,expiryDate:item.raw.expiryDate?new Date(item.raw.expiryDate):null,supplierId:supplier,purchaseReference:clean(invoiceNo)||current.purchaseNo,active:true}});
    await tx.purchaseItem.create({data:{purchaseId:current.id,ingredientId:item.ing.id,itemName:item.ing.name,quantity:item.qty,unit:item.ing.baseUnit,unitPrice:item.rate,total:item.total,batchNo:itemBatchNo||null,expiryDate:item.raw.expiryDate?new Date(item.raw.expiryDate):null,ingredientBatchId:batch.id}});
    if(running[item.ing.id]===undefined){const rows=await tx.$queryRaw`SELECT COALESCE(sum(quantity),0) AS balance FROM "IngredientBatch" WHERE "canteenId"=${req.canteenId}::uuid AND "ingredientId"=${item.ing.id}::uuid AND active=true`;running[item.ing.id]=D(rows[0]?.balance||0)}else running[item.ing.id]=running[item.ing.id].add(item.qty);
    await tx.ingredientLedger.create({data:{ingredientId:item.ing.id,batchId:batch.id,type:'PURCHASE',quantity:item.qty,unit:item.ing.baseUnit,balanceAfter:running[item.ing.id],referenceType:'PURCHASE',referenceId:current.id,note:`Purchase update ${current.purchaseNo}${invoiceNo?` · Invoice ${clean(invoiceNo)}`:''}`,createdById:req.user.id,movementDate:purchaseDate||new Date().toISOString().slice(0,10)}});
   }
   return tx.purchase.findUnique({where:{id:current.id},include:inc});
  });
  logs.info({requestId:req.id,purchaseId:req.params.id},'Purchase and stock receipt updated');
  res.json({success:true,message:'Purchase and kitchen stock updated',data:{purchase:out(p)}});
 }catch(error){
  logs.error({requestId:req.id,purchaseId:req.params.id,code:error.code},'Purchase update failed');
  throw error;
 }
}
export async function cancel(req,res){
 try{
  logs.info({requestId:req.id,purchaseId:req.params.id},'Cancelling purchase');
  const p=await db.$transaction(async tx=>{await lockPurchase(tx,req.params.id);const x=await tx.purchase.findUnique({where:{id:req.params.id},include:{items:true}});if(!x)throw new ApiError(404,'Purchase not found');if(x.status==='CANCELLED')throw new ApiError(409,'Purchase is already cancelled');const allocations=await tx.$queryRawSql('SELECT id FROM "VendorPaymentAllocation" WHERE "purchaseId"=$1::uuid LIMIT 1',[x.id]);if(allocations.length)throw new ApiError(409,'A purchase with a vendor payment cannot be cancelled');for(const i of x.items){if(!i.ingredientId||!i.ingredientBatchId)throw new ApiError(409,'Legacy food purchase cannot be reversed through the new Stock Master workflow');const b=await tx.ingredientBatch.findFirst({where:{id:i.ingredientBatchId,ingredientId:i.ingredientId}});if(!b||D(b.quantity).lt(i.quantity))throw new ApiError(409,'Cannot cancel purchase because some received stock has already been consumed or adjusted');const nextBatch=D(b.quantity).sub(i.quantity);await tx.ingredientBatch.update({where:{id:b.id},data:{quantity:nextBatch,active:nextBatch.gt(0)}});const rows=await tx.$queryRaw`SELECT COALESCE(sum(quantity),0) AS balance FROM "IngredientBatch" WHERE "canteenId"=${req.canteenId}::uuid AND "ingredientId"=${i.ingredientId}::uuid AND active=true`;await tx.ingredientLedger.create({data:{ingredientId:i.ingredientId,batchId:b.id,type:'RETURN',quantity:D(i.quantity).neg(),unit:i.unit,balanceAfter:rows[0]?.balance||0,referenceType:'PURCHASE',referenceId:x.id,note:`Purchase cancellation ${x.purchaseNo}`,createdById:req.user.id,movementDate:new Date().toISOString().slice(0,10)}})}await tx.purchase.update({where:{id:x.id},data:{status:'CANCELLED',cancelledAt:new Date(),cancelledById:req.user.id}});return tx.purchase.findUnique({where:{id:x.id},include:inc})});
  logs.info({requestId:req.id,purchaseId:req.params.id},'Purchase cancelled');res.json({success:true,message:'Purchase cancelled and received kitchen stock reversed',data:{purchase:out(p)}});
 }catch(error){logs.error({requestId:req.id,purchaseId:req.params.id,code:error.code},'Purchase cancellation failed');throw error}
}
