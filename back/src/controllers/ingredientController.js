import {lockIngredientBatch} from '../db/locks.js';
import {db} from '../config/db.js';
import {ApiError} from '../utils/apiError.js';
import {convertUnit} from '../utils/unitConversion.js';
import {legacy} from '../db/serialize.js';
import Decimal from 'decimal.js';
import {canonicalStockName,normalizeStockKey,stockCategory} from '../utils/stockMaster.js';
import logs from '../config/logger.js';
const D=v=>new Decimal(v??0);
const cleanName=v=>String(v||'').trim().replace(/\s+/g,' ');

export async function list(req,res){const q=cleanName(req.query.q);const where={...(req.query.status==='INACTIVE'?{active:false}:req.query.status==='ALL'?{}:{active:true}),...(q?{name:{contains:q,mode:'insensitive'}}:{})};const xs=await db.ingredient.findMany({where,include:{batches:{where:{active:true,quantity:{gt:0}},select:{quantity:true}}},orderBy:{name:'asc'},take:q?30:undefined});res.json({success:true,data:{ingredients:xs.map(x=>({...legacy(x),status:x.active===false?'INACTIVE':'ACTIVE',stock:x.batches.reduce((s,b)=>s+Number(b.quantity),0),batches:undefined}))}})}
async function duplicateFor(canteenId,name,excludeId){const canonical=canonicalStockName(name),key=normalizeStockKey(canonical);const exact=await db.$queryRaw`SELECT id,name FROM "Ingredient" WHERE "canteenId"=${canteenId}::uuid AND lower(trim(name))=lower(${canonical}) AND id<>COALESCE(${excludeId||null}::uuid,'00000000-0000-0000-0000-000000000000'::uuid) LIMIT 1`;if(exact.length)return exact[0];const rows=await db.$queryRaw`SELECT id,name FROM "Ingredient" WHERE "canteenId"=${canteenId}::uuid AND id<>COALESCE(${excludeId||null}::uuid,'00000000-0000-0000-0000-000000000000'::uuid)`;return rows.find(x=>normalizeStockKey(canonicalStockName(x.name))===key)}
export async function create(req,res){try{const name=canonicalStockName(cleanName(req.body.name));const reorderLevel=Number(req.body.reorderLevel||0);if(reorderLevel<0)throw new ApiError(400,'Minimum quantity cannot be negative');logs.info({canteenId:req.canteenId,name,reorderLevel},'Creating stock master item');const dup=await duplicateFor(req.canteenId,name);if(dup)throw new ApiError(409,`Stock item already exists as ${dup.name}. Select the existing item and restock it.`);const x=await db.ingredient.create({data:{name,category:req.body.category||stockCategory(name),baseUnit:req.body.baseUnit,active:req.body.status!=='INACTIVE',reorderLevel}});logs.info({ingredientId:x.id,reorderLevel},'Stock master item created');res.status(201).json({success:true,message:'Stock item created',data:{ingredient:legacy(x)}})}catch(error){logs.error({message:error.message,code:error.code},'Stock master item create failed');throw error}}
export async function update(req,res){
 try{
  const current=await db.ingredient.findFirst({where:{id:req.params.id}});
  if(!current)throw new ApiError(404,'Stock item not found');
  const name=req.body.name?canonicalStockName(cleanName(req.body.name)):current.name;
  if(req.body.name){const dup=await duplicateFor(req.canteenId,name,current.id);if(dup)throw new ApiError(409,`Stock item already exists as ${dup.name}`)}
  const reorderLevel=req.body.reorderLevel===undefined?undefined:Number(req.body.reorderLevel||0);
  if(reorderLevel!==undefined&&(!Number.isFinite(reorderLevel)||reorderLevel<0))throw new ApiError(400,'Minimum quantity must be a non-negative number');
  const nextUnit=req.body.baseUnit??current.baseUnit,unitChanged=nextUnit!==current.baseUnit;
  if(unitChanged&&req.body.confirmUnitRelabel!==true)throw new ApiError(409,'Confirm the unit correction before changing the standard UOM');
  logs.info({ingredientId:current.id,reorderLevel,fromUnit:current.baseUnit,toUnit:nextUnit,unitChanged},'Updating stock master item');
  const result=await db.$transaction(async tx=>{
   const locked=await tx.$queryRaw`SELECT id FROM "Ingredient" WHERE id=${current.id}::uuid AND "canteenId"=${req.canteenId}::uuid FOR UPDATE`;
   if(!locked.length)throw new ApiError(404,'Stock item not found');
   const relabelled={batches:0,ledgers:0,wastages:0,purchaseItems:0,productionConsumptions:0};
   if(unitChanged){
    relabelled.batches=(await tx.ingredientBatch.updateMany({where:{ingredientId:current.id,unit:current.baseUnit},data:{unit:nextUnit}})).count;
    relabelled.ledgers=(await tx.ingredientLedger.updateMany({where:{ingredientId:current.id,unit:current.baseUnit},data:{unit:nextUnit}})).count;
    relabelled.wastages=(await tx.wastage.updateMany({where:{ingredientId:current.id,unit:current.baseUnit},data:{unit:nextUnit}})).count;
    relabelled.purchaseItems=(await tx.purchaseItem.updateMany({where:{ingredientId:current.id,unit:current.baseUnit},data:{unit:nextUnit}})).count;
    relabelled.productionConsumptions=(await tx.productionIngredientConsumption.updateMany({where:{ingredientId:current.id,unit:current.baseUnit},data:{unit:nextUnit}})).count;
   }
   const ingredient=await tx.ingredient.update({where:{id:current.id},data:{...(req.body.name!==undefined&&{name}),...(req.body.category!==undefined&&{category:req.body.category}),...(unitChanged&&{baseUnit:nextUnit}),...(req.body.status!==undefined&&{active:req.body.status==='ACTIVE'}),...(reorderLevel!==undefined&&{reorderLevel})}});
   return {ingredient,relabelled};
  });
  logs.info({ingredientId:result.ingredient.id,reorderLevel:result.ingredient.reorderLevel,unitChanged,relabelled:result.relabelled},'Stock master item updated');
  res.json({success:true,message:unitChanged?'Stock item and linked unit records corrected':'Stock item updated',data:{ingredient:legacy(result.ingredient)}});
 }catch(error){logs.error({ingredientId:req.params.id,message:error.message,code:error.code},'Stock master item update failed');throw error}
}
export async function receive(req,res){const {ingredient,quantity,unit,unitCost=0,expiryDate,supplier,purchaseReference}=req.body;const suppliedBatch=cleanName(req.body.batchNo);const internalBatch=suppliedBatch||`RCV-${Date.now()}`;const batch=await db.$transaction(async tx=>{const ing=await tx.ingredient.findFirst({where:{id:ingredient,active:true}});if(!ing)throw new ApiError(404,'Stock item not found');if(supplier){const exists=await tx.supplier.findFirst({where:{id:supplier,status:'ACTIVE'}});if(!exists)throw new ApiError(400,'Selected supplier is not available for this canteen')}const qty=convertUnit(Number(quantity),unit,ing.baseUnit);const b=await tx.ingredientBatch.create({data:{ingredientId:ingredient,batchNo:internalBatch,quantity:qty,unit:ing.baseUnit,unitCost:Number(unitCost||0),expiryDate:expiryDate?new Date(expiryDate):null,supplierId:supplier||null,purchaseReference:cleanName(purchaseReference)||null}});const rows=await tx.$queryRaw`SELECT COALESCE(sum(quantity),0) AS balance FROM "IngredientBatch" WHERE "canteenId"=${req.canteenId}::uuid AND "ingredientId"=${ingredient}::uuid AND active=true`;await tx.ingredientLedger.create({data:{ingredientId:ingredient,batchId:b.id,type:'PURCHASE',quantity:qty,unit:ing.baseUnit,balanceAfter:rows[0]?.balance||qty,referenceType:'PURCHASE',note:[suppliedBatch&&`Batch ${suppliedBatch}`,purchaseReference&&`Ref ${cleanName(purchaseReference)}`].filter(Boolean).join(' · ')||'Stock received',createdById:req.user.id}});return b});res.status(201).json({success:true,message:'Stock received into existing stock item',data:{batch:legacy(batch)}})}

export async function batches(req,res){const ing=await db.ingredient.findFirst({where:{id:req.params.id}});if(!ing)throw new ApiError(404,'Stock item not found');const xs=await db.ingredientBatch.findMany({where:{ingredientId:ing.id},include:{supplier:true},orderBy:{receivedAt:'desc'}});res.json({success:true,data:{ingredient:legacy(ing),availableQuantity:xs.filter(x=>x.active).reduce((n,x)=>n+Number(x.quantity||0),0),batches:xs.map(x=>({...legacy(x),supplier:x.supplier?legacy(x.supplier):null}))}})}

export async function stockHistory(req,res){
 try{
  const date=/^\d{4}-\d{2}-\d{2}$/.test(req.query.date||'')?req.query.date:new Date().toISOString().slice(0,10);
  logs.info('Loading ingredient stock history',{canteenId:req.canteenId,date});
  const [rows,stockValueRows]=await Promise.all([db.$queryRaw`
    SELECT i.id,i.name,i."baseUnit",i."reorderLevel",b."nextExpiryDate",COALESCE(b."expiringBatches",0) AS "expiringBatches",
      COALESCE(sum(CASE WHEN COALESCE(l."movementDate", l."createdAt"::date) < ${date}::date THEN l.quantity ELSE 0 END),0) AS opening,
      COALESCE(sum(CASE WHEN COALESCE(l."movementDate", l."createdAt"::date) = ${date}::date AND l.type='PURCHASE' THEN l.quantity ELSE 0 END),0) AS received,
      COALESCE(sum(CASE WHEN COALESCE(l."movementDate", l."createdAt"::date) = ${date}::date AND l.type IN ('SALE_CONSUMPTION','PRODUCTION_CONSUMPTION') THEN -l.quantity ELSE 0 END),0) AS consumption,
      COALESCE(sum(CASE WHEN COALESCE(l."movementDate", l."createdAt"::date) = ${date}::date AND l.type='ADJUSTMENT' THEN l.quantity ELSE 0 END),0) AS adjustments,
      COALESCE(sum(CASE WHEN COALESCE(l."movementDate", l."createdAt"::date) = ${date}::date AND l.type IN ('WASTAGE','RETURN') THEN l.quantity ELSE 0 END),0) AS other,
      COALESCE(sum(CASE WHEN COALESCE(l."movementDate", l."createdAt"::date) <= ${date}::date THEN l.quantity ELSE 0 END),0) AS closing
    FROM "Ingredient" i LEFT JOIN "IngredientLedger" l ON l."ingredientId"=i.id AND l."canteenId"=i."canteenId"
    LEFT JOIN (
      SELECT "ingredientId",min("expiryDate") FILTER (WHERE "expiryDate" IS NOT NULL) AS "nextExpiryDate",
        count(*) FILTER (WHERE "expiryDate" IS NOT NULL AND "expiryDate"<=(${date}::date + interval '7 days')) AS "expiringBatches"
      FROM "IngredientBatch" WHERE "canteenId"=${req.canteenId}::uuid AND active=true AND quantity>0 GROUP BY "ingredientId"
    ) b ON b."ingredientId"=i.id
    WHERE i."canteenId"=${req.canteenId}::uuid AND i.active=true GROUP BY i.id,i.name,i."baseUnit",i."reorderLevel",b."nextExpiryDate",b."expiringBatches" ORDER BY i.name`,
    db.$queryRaw`SELECT COALESCE(sum(b.quantity*COALESCE(NULLIF(b."unitCost",0),i."costPerBaseUnit",0)),0) "stockValue" FROM "IngredientBatch" b JOIN "Ingredient" i ON i.id=b."ingredientId" WHERE b."canteenId"=${req.canteenId}::uuid AND b.active=true AND b.quantity>0`]);
  logs.info('Ingredient stock history loaded',{canteenId:req.canteenId,date,count:rows.length});
  res.json({success:true,data:{date,stockValue:Number(stockValueRows[0]?.stockValue||0),items:rows.map(x=>({...x,nextExpiryDate:x.nextExpiryDate,expiringBatches:Number(x.expiringBatches||0),opening:Number(x.opening),received:Number(x.received),consumption:Number(x.consumption),adjustments:Number(x.adjustments),other:Number(x.other),closing:Number(x.closing)}))}})
 }catch(e){logs.error('Failed to load ingredient stock history',{canteenId:req.canteenId,message:e.message});throw e}
}

export async function adjustmentHistory(req,res){
  const date=/^\d{4}-\d{2}-\d{2}$/.test(req.query.date||'')?req.query.date:null;
  const rows=await db.$queryRaw`SELECT l.id,l."movementDate",l.quantity,l.unit,l."adjustmentReason",l."adjustmentNotes",l."createdAt",i.id AS "ingredientId",i.name AS "itemName",u.name AS "createdByName" FROM "IngredientLedger" l JOIN "Ingredient" i ON i.id=l."ingredientId" LEFT JOIN "User" u ON u.id=l."createdById" WHERE l."canteenId"=${req.canteenId}::uuid AND l.type='ADJUSTMENT' AND (${date}::date IS NULL OR COALESCE(l."movementDate",l."createdAt"::date)=${date}::date) ORDER BY COALESCE(l."movementDate",l."createdAt"::date) DESC,l."createdAt" DESC LIMIT 250`;
  res.json({success:true,data:{adjustments:rows.map(x=>({...x,quantity:Number(x.quantity),direction:Number(x.quantity)>=0?'INCREASE':'DECREASE',adjustmentQuantity:Math.abs(Number(x.quantity))}))}})
}

export async function adjustStock(req,res){const {ingredient,reason,notes='',direction,date}=req.body;const ing=await db.ingredient.findFirst({where:{id:ingredient,active:true}});if(!ing)throw new ApiError(404,'Stock item not found');let qty;try{qty=D(convertUnit(Number(req.body.quantity),req.body.unit||ing.baseUnit,ing.baseUnit)).abs()}catch{throw new ApiError(400,'Invalid quantity or unit')}if(qty.isZero())throw new ApiError(400,'Adjustment quantity must be greater than zero');const delta=direction==='DECREASE'?qty.neg():qty;const movementDate=date||new Date().toISOString().slice(0,10);await db.$transaction(async tx=>{let totalRows=await tx.$queryRaw`SELECT COALESCE(sum(quantity),0) AS balance FROM "IngredientBatch" WHERE "canteenId"=${req.canteenId}::uuid AND "ingredientId"=${ingredient}::uuid AND active=true`;let total=D(totalRows[0]?.balance||0);if(total.add(delta).lt(0))throw new ApiError(409,'Adjustment would make stock negative');const auditNote=`${reason}${notes?` · ${notes}`:''}`;async function ledger(batchId,amount,balance){await tx.$executeRaw`INSERT INTO "IngredientLedger" ("ingredientId","batchId",type,quantity,unit,"balanceAfter","referenceType",note,"createdById","canteenId","movementDate","adjustmentReason","adjustmentNotes") VALUES (${ingredient}::uuid,${batchId}::uuid,'ADJUSTMENT',${amount.toString()}::decimal,${ing.baseUnit}::"Unit",${balance.toString()}::decimal,'ADJUSTMENT',${auditNote},${req.user.id}::uuid,${req.canteenId}::uuid,${movementDate}::date,${reason},${notes||null})`}
if(delta.gt(0)){const b=await tx.ingredientBatch.create({data:{ingredientId:ingredient,batchNo:`ADJ-${Date.now()}`,quantity:delta,unit:ing.baseUnit,unitCost:0,receivedAt:new Date(),active:true}});await ledger(b.id,delta,total.add(delta))}else{let remaining=delta.abs();const batches=await tx.ingredientBatch.findMany({where:{ingredientId:ingredient,active:true,quantity:{gt:0}},orderBy:[{expiryDate:{sort:'asc',nulls:'last'}},{receivedAt:'asc'}]});for(const b of batches){if(remaining.lte(0))break;await lockIngredientBatch(tx,b.id);const fresh=await tx.ingredientBatch.findUnique({where:{id:b.id}}),take=Decimal.min(D(fresh.quantity),remaining),next=D(fresh.quantity).sub(take);await tx.ingredientBatch.update({where:{id:b.id},data:{quantity:next,active:next.gt(0)}});total=total.sub(take);await ledger(b.id,take.neg(),total);remaining=remaining.sub(take)}}});res.json({success:true,message:'Kitchen stock adjusted'})}

export async function wastage(req,res){const {ingredient,batch,quantity,unit,reason,notes}=req.body;const record=await db.$transaction(async tx=>{const ing=await tx.ingredient.findFirst({where:{id:ingredient,active:true}});if(!ing)throw new ApiError(404,'Ingredient not found');let remaining=D(convertUnit(Number(quantity),unit,ing.baseUnit));const batches=await tx.ingredientBatch.findMany({where:{ingredientId:ingredient,active:true,quantity:{gt:0},...(batch&&{id:batch})},orderBy:[{expiryDate:{sort:'asc',nulls:'last'}},{receivedAt:'asc'}]});for(const b of batches){if(remaining.lte(0))break;await lockIngredientBatch(tx,b.id);const fresh=await tx.ingredientBatch.findUnique({where:{id:b.id}}),take=Decimal.min(fresh.quantity,remaining),next=D(fresh.quantity).sub(take);await tx.ingredientBatch.update({where:{id:b.id},data:{quantity:next,active:next.gt(0)}});await tx.ingredientLedger.create({data:{ingredientId:ingredient,batchId:b.id,type:'WASTAGE',quantity:take.neg(),unit:ing.baseUnit,balanceAfter:next,referenceType:'WASTAGE',note:notes||reason,createdById:req.user.id}});remaining=remaining.sub(take)}if(remaining.gt(0))throw new ApiError(409,'Insufficient ingredient stock');return tx.wastage.create({data:{ingredientId:ingredient,batchId:batch||null,quantity:convertUnit(Number(quantity),unit,ing.baseUnit),unit:ing.baseUnit,reason,notes,createdById:req.user.id}})});res.status(201).json({success:true,message:'Wastage recorded',data:{wastage:legacy(record)}})}
