import logs from '../config/logger.js';
import {db} from '../config/db.js';
import {ApiError} from '../utils/apiError.js';
import {money as D} from '../utils/money.js';

const MODES=new Set(['CASH','UPI','BANK_TRANSFER','CARD','OTHER']);
const clean=value=>String(value||'').trim().replace(/\s+/g,' ');
const asPaisa=value=>{const number=Number(value||0);if(!Number.isSafeInteger(number))throw new ApiError(500,'Amount exceeds the supported paisa range');return number};
const dateOnly=value=>String(value||'').slice(0,10);

function outstandingRow(row){return{supplierId:row.supplierId,name:row.name,company:row.company||'',purchaseCount:Number(row.purchaseCount||0),outstandingPaisa:asPaisa(row.outstandingPaisa),overduePaisa:asPaisa(row.overduePaisa),oldestDueDate:row.oldestDueDate?dateOnly(row.oldestDueDate):null}}
function purchaseRow(row){return{id:row.id,purchaseNo:row.purchaseNo,invoiceNo:row.invoiceNo||'',purchaseDate:dateOnly(row.purchaseDate),dueDate:row.dueDate?dateOnly(row.dueDate):null,totalPaisa:asPaisa(row.totalPaisa),paidPaisa:asPaisa(row.paidPaisa),outstandingPaisa:asPaisa(row.outstandingPaisa),paymentStatus:row.paymentStatus}}
function paymentRow(row){return{id:row.id,vendorPaymentNo:row.vendorPaymentNo,supplierId:row.supplierId,supplier:row.supplier,paymentDate:dateOnly(row.paymentDate),mode:row.mode,amountPaisa:asPaisa(row.amountPaisa),reference:row.reference||'',notes:row.notes||'',status:row.status,createdBy:row.createdBy||'',createdAt:row.createdAt}}
function reversalRow(row){return row?{id:row.id,vendorPaymentReversalNo:row.vendorPaymentReversalNo,vendorPaymentId:row.vendorPaymentId,reason:row.reason,reversedBy:row.reversedBy||'',reversedAt:row.reversedAt}:null}

async function loadPaymentDetail(connection,canteenId,paymentId,{lock=false}={}){
 const rows=await connection.$queryRawSql(`SELECT vp.id,vp."vendorPaymentNo",vp."supplierId",COALESCE(s.company,s.name) supplier,vp."paymentDate",vp.mode,vp."amountPaisa",vp.reference,vp.notes,vp.status,u.name AS "createdBy",vp."createdAt" FROM "VendorPayment" vp JOIN "Supplier" s ON s.id=vp."supplierId" LEFT JOIN "User" u ON u.id=vp."createdById" WHERE vp.id=$1::uuid AND vp."canteenId"=$2::uuid${lock?' FOR UPDATE OF vp':''}`,[paymentId,canteenId]);
 if(!rows[0])return null;
 const allocationRows=await connection.$queryRawSql(`SELECT vpa.id,vpa."purchaseId",p."purchaseNo",p."invoiceNo",vpa."amountPaisa" FROM "VendorPaymentAllocation" vpa JOIN "Purchase" p ON p.id=vpa."purchaseId" WHERE vpa."vendorPaymentId"=$1::uuid AND p."canteenId"=$2::uuid ORDER BY p."purchaseDate",p."purchaseNo"`,[paymentId,canteenId]);
 const reversalRows=await connection.$queryRawSql(`SELECT vpr.id,vpr."vendorPaymentReversalNo",vpr."vendorPaymentId",vpr.reason,u.name AS "reversedBy",vpr."createdAt" AS "reversedAt" FROM "VendorPaymentReversal" vpr LEFT JOIN "User" u ON u.id=vpr."createdById" WHERE vpr."vendorPaymentId"=$1::uuid AND vpr."canteenId"=$2::uuid`,[paymentId,canteenId]);
 return{...paymentRow(rows[0]),allocations:allocationRows.map(row=>({id:row.id,purchaseId:row.purchaseId,purchaseNo:row.purchaseNo,invoiceNo:row.invoiceNo||'',amountPaisa:asPaisa(row.amountPaisa)})),reversal:reversalRow(reversalRows[0])};
}

async function nextVendorPaymentNo(tx,paymentDate){
 await tx.$queryRawSql("SELECT pg_advisory_xact_lock(hashtext('vendor-payment:' || $1::text))",[paymentDate]);
 const rows=await tx.$queryRawSql('SELECT COALESCE(max(right("vendorPaymentNo",4)::int),0)+1 AS number FROM "VendorPayment" WHERE "paymentDate"=$1::date',[paymentDate]);
 const number=Number(rows[0]?.number||1);if(number>9999)throw new ApiError(409,'Daily vendor payment number limit reached');
 const [year,month,day]=paymentDate.split('-');return`VPM${day}${month}${year.slice(-2)}${String(number).padStart(4,'0')}`;
}

async function nextVendorPaymentReversalNo(tx,reversalDate){
 await tx.$queryRawSql("SELECT pg_advisory_xact_lock(hashtext('vendor-payment-reversal:' || $1::text))",[reversalDate]);
 const rows=await tx.$queryRawSql('SELECT COALESCE(max(right("vendorPaymentReversalNo",4)::int),0)+1 AS number FROM "VendorPaymentReversal" WHERE "createdAt"::date=$1::date',[reversalDate]);
 const number=Number(rows[0]?.number||1);if(number>9999)throw new ApiError(409,'Daily vendor payment reversal number limit reached');
 const [year,month,day]=reversalDate.split('-');return`VPR${day}${month}${year.slice(-2)}${String(number).padStart(4,'0')}`;
}

export async function outstanding(req,res){
 try{
  logs.info({canteenId:req.canteenId},'Loading supplier outstanding');
  const rows=await db.$queryRawSql(`SELECT s.id AS "supplierId",s.name,s.company,count(p.id)::int AS "purchaseCount",round(sum(p."balanceDue")*100)::bigint AS "outstandingPaisa",round(sum(CASE WHEN p."dueDate"::date<current_date THEN p."balanceDue" ELSE 0 END)*100)::bigint AS "overduePaisa",min(p."dueDate") FILTER(WHERE p."balanceDue">0) AS "oldestDueDate" FROM "Purchase" p JOIN "Supplier" s ON s.id=p."supplierId" WHERE p."canteenId"=$1::uuid AND p.status<>'CANCELLED' AND p."balanceDue">0 GROUP BY s.id,s.name,s.company ORDER BY sum(p."balanceDue") DESC,s.name`,[req.canteenId]);
  const suppliers=rows.map(outstandingRow),summary=suppliers.reduce((value,row)=>({supplierCount:value.supplierCount+1,totalOutstandingPaisa:value.totalOutstandingPaisa+row.outstandingPaisa,overduePaisa:value.overduePaisa+row.overduePaisa}),{supplierCount:0,totalOutstandingPaisa:0,overduePaisa:0});
  logs.info({canteenId:req.canteenId,suppliers:suppliers.length},'Supplier outstanding loaded');
  res.json({success:true,data:{summary,suppliers}});
 }catch(error){logs.error({canteenId:req.canteenId,message:error.message},'Supplier outstanding load failed');throw error}
}

export async function supplierPurchases(req,res){
 try{
  logs.info({canteenId:req.canteenId,supplierId:req.params.supplierId},'Loading supplier open purchases');
  const supplierRows=await db.$queryRawSql('SELECT id,name,company FROM "Supplier" WHERE id=$1::uuid AND status=\'ACTIVE\'',[req.params.supplierId]);
  if(!supplierRows[0])throw new ApiError(404,'Active supplier not found');
  const rows=await db.$queryRawSql(`SELECT id,"purchaseNo","invoiceNo","purchaseDate","dueDate",round(total*100)::bigint AS "totalPaisa",round("amountPaid"*100)::bigint AS "paidPaisa",round("balanceDue"*100)::bigint AS "outstandingPaisa","paymentStatus" FROM "Purchase" WHERE "canteenId"=$1::uuid AND "supplierId"=$2::uuid AND status<>'CANCELLED' AND "balanceDue">0 ORDER BY COALESCE("dueDate","purchaseDate") ASC,"purchaseDate" ASC`,[req.canteenId,req.params.supplierId]);
  const purchases=rows.map(purchaseRow),outstandingPaisa=purchases.reduce((sum,row)=>sum+row.outstandingPaisa,0);
  logs.info({supplierId:req.params.supplierId,purchases:purchases.length},'Supplier open purchases loaded');
  res.json({success:true,data:{supplier:{id:supplierRows[0].id,name:supplierRows[0].name,company:supplierRows[0].company||''},outstandingPaisa,purchases}});
 }catch(error){logs.error({supplierId:req.params.supplierId,message:error.message},'Supplier open purchases load failed');throw error}
}

export async function list(req,res){
 try{
  logs.info({canteenId:req.canteenId},'Loading vendor payment history');
  const rows=await db.$queryRawSql(`SELECT vp.id,vp."vendorPaymentNo",vp."supplierId",COALESCE(s.company,s.name) supplier,vp."paymentDate",vp.mode,vp."amountPaisa",vp.reference,vp.notes,vp.status,u.name AS "createdBy",vp."createdAt" FROM "VendorPayment" vp JOIN "Supplier" s ON s.id=vp."supplierId" LEFT JOIN "User" u ON u.id=vp."createdById" WHERE vp."canteenId"=$1::uuid ORDER BY vp."paymentDate" DESC,vp."createdAt" DESC LIMIT 200`,[req.canteenId]);
  logs.info({canteenId:req.canteenId,payments:rows.length},'Vendor payment history loaded');
  res.json({success:true,data:{payments:rows.map(paymentRow)}});
 }catch(error){logs.error({canteenId:req.canteenId,message:error.message},'Vendor payment history load failed');throw error}
}

export async function getOne(req,res){
 try{
  logs.info({canteenId:req.canteenId,paymentId:req.params.paymentId},'Loading vendor payment details');
  const payment=await loadPaymentDetail(db,req.canteenId,req.params.paymentId);
  if(!payment)throw new ApiError(404,'Vendor payment not found');
  logs.info({canteenId:req.canteenId,paymentId:req.params.paymentId},'Vendor payment details loaded');
  res.json({success:true,data:{payment}});
 }catch(error){logs.error({canteenId:req.canteenId,paymentId:req.params.paymentId,message:error.message},'Vendor payment detail load failed');throw error}
}

export async function create(req,res){
 try{
  const supplierId=req.body.supplierId,paymentDate=String(req.body.paymentDate),mode=String(req.body.mode||'').toUpperCase(),amountPaisa=Number(req.body.amountPaisa),reference=clean(req.body.reference),notes=clean(req.body.notes),allocations=Array.isArray(req.body.allocations)?req.body.allocations:[];
  logs.info({canteenId:req.canteenId,supplierId,allocationCount:allocations.length},'Creating vendor payment');
  if(!MODES.has(mode))throw new ApiError(400,'Choose a valid payment mode');
  if(!Number.isSafeInteger(amountPaisa)||amountPaisa<=0)throw new ApiError(400,'Payment amount must be a positive paisa integer');
  if(!allocations.length)throw new ApiError(400,'Allocate the payment to at least one purchase');
  const normalized=allocations.map(row=>({purchaseId:String(row.purchaseId||''),amountPaisa:Number(row.amountPaisa)}));
  if(new Set(normalized.map(row=>row.purchaseId)).size!==normalized.length)throw new ApiError(400,'A purchase can be allocated only once per payment');
  if(normalized.some(row=>!Number.isSafeInteger(row.amountPaisa)||row.amountPaisa<=0))throw new ApiError(400,'Each allocation must be a positive paisa integer');
  if(normalized.reduce((sum,row)=>sum+row.amountPaisa,0)!==amountPaisa)throw new ApiError(400,'Allocation total must equal payment amount');
  const payment=await db.$transaction(async tx=>{
   const supplierRows=await tx.$queryRawSql('SELECT id FROM "Supplier" WHERE id=$1::uuid AND status=\'ACTIVE\'',[supplierId]);if(!supplierRows[0])throw new ApiError(400,'Active supplier not found');
   const purchaseIds=normalized.map(row=>row.purchaseId);
   const purchases=await tx.$queryRawSql(`SELECT id,"purchaseNo","balanceDue" FROM "Purchase" WHERE id=ANY($1::uuid[]) AND "canteenId"=$2::uuid AND "supplierId"=$3::uuid AND status<>'CANCELLED' FOR UPDATE`,[purchaseIds,req.canteenId,supplierId]);
   if(purchases.length!==purchaseIds.length)throw new ApiError(409,'One or more selected purchases are unavailable');
   const purchaseMap=new Map(purchases.map(row=>[row.id,row]));
   for(const allocation of normalized){const duePaisa=D(purchaseMap.get(allocation.purchaseId).balanceDue).mul(100);if(duePaisa.lt(allocation.amountPaisa))throw new ApiError(409,`Payment exceeds the outstanding amount for ${purchaseMap.get(allocation.purchaseId).purchaseNo}`)}
   const vendorPaymentNo=await nextVendorPaymentNo(tx,paymentDate);
   const inserted=await tx.$queryRawSql(`INSERT INTO "VendorPayment"("vendorPaymentNo","canteenId","supplierId","paymentDate",mode,"amountPaisa",reference,notes,"createdById") VALUES($1,$2::uuid,$3::uuid,$4::date,$5,$6::bigint,$7,$8,$9::uuid) RETURNING *`,[vendorPaymentNo,req.canteenId,supplierId,paymentDate,mode,amountPaisa,reference||null,notes||null,req.user.id]);
   const result={...inserted[0],allocations:[]};
   for(const allocation of normalized){
    const allocationRows=await tx.$queryRawSql(`INSERT INTO "VendorPaymentAllocation"("vendorPaymentId","purchaseId","amountPaisa") VALUES($1::uuid,$2::uuid,$3::bigint) RETURNING id`,[result.id,allocation.purchaseId,allocation.amountPaisa]);
    const amountRupees=D(allocation.amountPaisa).div(100).toString();
    await tx.$queryRawSql(`INSERT INTO "PurchasePayment"("canteenId","purchaseId",mode,amount,reference,"createdById","vendorPaymentAllocationId") VALUES($1::uuid,$2::uuid,$3,$4::numeric,$5,$6::uuid,$7::uuid)`,[req.canteenId,allocation.purchaseId,mode,amountRupees,[vendorPaymentNo,reference].filter(Boolean).join(' | '),req.user.id,allocationRows[0].id]);
    await tx.$queryRawSql(`UPDATE "Purchase" SET "amountPaid"="amountPaid"+$2::numeric,"balanceDue"="balanceDue"-$2::numeric,"paymentStatus"=CASE WHEN "balanceDue"-$2::numeric=0 THEN 'PAID' ELSE 'PARTIALLY_PAID' END,"updatedAt"=now() WHERE id=$1::uuid`,[allocation.purchaseId,amountRupees]);
    result.allocations.push({purchaseId:allocation.purchaseId,amountPaisa:allocation.amountPaisa});
   }
   return result;
  });
  const output={id:payment.id,vendorPaymentNo:payment.vendorPaymentNo,supplierId:payment.supplierId,paymentDate:dateOnly(payment.paymentDate),mode:payment.mode,amountPaisa:asPaisa(payment.amountPaisa),reference:payment.reference||'',notes:payment.notes||'',status:payment.status,allocations:payment.allocations};
  logs.info({vendorPaymentId:payment.id,vendorPaymentNo:payment.vendorPaymentNo},'Vendor payment created');
  res.status(201).json({success:true,message:'Vendor payment recorded',data:{payment:output}});
 }catch(error){logs.error({canteenId:req.canteenId,message:error.message},'Vendor payment creation failed');throw error}
}

export async function reverse(req,res){
 try{
  const reason=clean(req.body.reason),reversalDate=new Date().toISOString().slice(0,10);
  logs.info({canteenId:req.canteenId,paymentId:req.params.paymentId},'Reversing vendor payment');
  const result=await db.$transaction(async tx=>{
   const payment=await loadPaymentDetail(tx,req.canteenId,req.params.paymentId,{lock:true});
   if(!payment)throw new ApiError(404,'Vendor payment not found');
   if(payment.status==='REVERSED')throw new ApiError(409,'Vendor payment is already reversed');
   const allocations=await tx.$queryRawSql(`SELECT vpa.id,vpa."purchaseId",vpa."amountPaisa",p."purchaseNo",p.total,p."amountPaid",p."balanceDue",p.status FROM "VendorPaymentAllocation" vpa JOIN "Purchase" p ON p.id=vpa."purchaseId" WHERE vpa."vendorPaymentId"=$1::uuid AND p."canteenId"=$2::uuid FOR UPDATE OF vpa,p`,[payment.id,req.canteenId]);
   if(!allocations.length)throw new ApiError(409,'Vendor payment has no allocations to reverse');
   for(const allocation of allocations){
    if(allocation.status==='CANCELLED')throw new ApiError(409,`Purchase ${allocation.purchaseNo} is cancelled`);
    const amountRupees=D(allocation.amountPaisa).div(100),paid=D(allocation.amountPaid),balance=D(allocation.balanceDue);
    if(paid.lt(amountRupees))throw new ApiError(409,`Purchase ${allocation.purchaseNo} no longer has enough paid balance to reverse`);
    if(balance.add(amountRupees).gt(D(allocation.total)))throw new ApiError(409,`Purchase ${allocation.purchaseNo} balance cannot exceed its total`);
    await tx.$queryRawSql(`UPDATE "Purchase" SET "amountPaid"="amountPaid"-$2::numeric,"balanceDue"="balanceDue"+$2::numeric,"paymentStatus"=CASE WHEN "amountPaid"-$2::numeric=0 THEN 'UNPAID' ELSE 'PARTIALLY_PAID' END,"updatedAt"=now() WHERE id=$1::uuid`,[allocation.purchaseId,amountRupees.toString()]);
    const purchasePayments=await tx.$queryRawSql(`UPDATE "PurchasePayment" SET status='REVERSED' WHERE "vendorPaymentAllocationId"=$1::uuid AND status='POSTED' RETURNING id`,[allocation.id]);
    if(!purchasePayments.length)throw new ApiError(409,`Purchase payment for ${allocation.purchaseNo} is unavailable for reversal`);
   }
   const vendorPaymentReversalNo=await nextVendorPaymentReversalNo(tx,reversalDate);
   const reversalRows=await tx.$queryRawSql(`INSERT INTO "VendorPaymentReversal"("vendorPaymentReversalNo","vendorPaymentId","canteenId",reason,"createdById") VALUES($1,$2::uuid,$3::uuid,$4,$5::uuid) RETURNING id,"vendorPaymentReversalNo","vendorPaymentId",reason,"createdAt" AS "reversedAt"`,[vendorPaymentReversalNo,payment.id,req.canteenId,reason,req.user.id]);
   await tx.$queryRawSql(`UPDATE "VendorPayment" SET status='REVERSED',"updatedAt"=now() WHERE id=$1::uuid`,[payment.id]);
   const updated=await loadPaymentDetail(tx,req.canteenId,payment.id);
   return{payment:updated,reversal:{...reversalRow(reversalRows[0]),reversedBy:req.user.name||''}};
  });
  logs.info({paymentId:req.params.paymentId,reversalNo:result.reversal.vendorPaymentReversalNo},'Vendor payment reversed');
  res.status(201).json({success:true,message:'Vendor payment reversed and purchase balances restored',data:result});
 }catch(error){logs.error({canteenId:req.canteenId,paymentId:req.params.paymentId,message:error.message},'Vendor payment reversal failed');throw error}
}
