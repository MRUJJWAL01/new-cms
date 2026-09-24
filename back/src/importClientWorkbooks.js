import logs from './config/logger.js';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {connectDB,disconnectDB,db} from './config/db.js';
import {canonicalStockName,normalizeStockKey,stockCategory} from './utils/stockMaster.js';

const source=JSON.parse(await readFile(new URL('./data/client-workbook-seed.json',import.meta.url),'utf8'));
const clean=x=>String(x||'').trim();
const sourceKey=(type,row,index)=>`${row?.source||'Workbook'}|${row?.sheet||type}|${row?.date||'na'}|${index}`;

async function recordRaw(tx,canteenId,type,row,index,defaultSheet,status='PRESERVED'){
  const key=sourceKey(type,row,index);
  const exists=(await tx.$queryRaw`SELECT 1 FROM "ClientImportRecord" WHERE "canteenId"=${canteenId}::uuid AND "sourceKey"=${key}`)[0];
  if(exists)return false;
  await tx.$queryRaw`INSERT INTO "ClientImportRecord"("canteenId","sourceKey","sourceWorkbook","sourceSheet","businessDate","recordType",payload,status) VALUES (${canteenId}::uuid,${key},${row?.source||'Workbook'},${row?.sheet||defaultSheet},${row?.date||null}::date,${type},${JSON.stringify(row)}::jsonb,${status})`;
  return true;
}

export async function importClientWorkbooks({adminId=null,canteenId=null}={}){
  const admin=adminId?await db.user.findUnique({where:{id:adminId}}):await db.user.findFirst({where:{role:{in:['MASTER_ADMIN','ADMIN']},status:'ACTIVE'}});
  if(!admin)throw new Error('An active administrator is required before importing client history.');
  let canteen=canteenId?await db.canteen.findUnique({where:{id:canteenId}}):await db.canteen.findFirst({where:{code:source.canteen.code}});
  if(!canteen)canteen=await db.canteen.create({data:{code:source.canteen.code,name:source.canteen.name,companyName:'Krishna Facility',siteName:source.canteen.siteName,location:source.canteen.location,status:'ACTIVE'}});

  const existing=await db.$queryRaw`SELECT id,name FROM "Ingredient" WHERE "canteenId"=${canteen.id}::uuid`;
  const known=new Set(existing.map(x=>normalizeStockKey(canonicalStockName(x.name))));
  for(const row of source.stockMaster){const name=canonicalStockName(clean(row.name)),norm=normalizeStockKey(name);if(!known.has(norm)){await db.ingredient.create({data:{canteenId:canteen.id,name,baseUnit:row.baseUnit,category:stockCategory(name),active:true,reorderLevel:0,costPerBaseUnit:0}});known.add(norm)}}
  for(const name of source.suppliers){await db.$transaction(async tx=>{let supplier=await tx.supplier.findFirst({where:{name,canteenId:canteen.id}});if(!supplier)supplier=await tx.supplier.create({data:{canteenId:canteen.id,name,company:name,status:'ACTIVE',phone:'9000000000'}});if(!await tx.supplierCanteen.findFirst({where:{supplierId:supplier.id,canteenId:canteen.id}}))await tx.supplierCanteen.create({data:{supplierId:supplier.id,canteenId:canteen.id}})})}

  // Preserve every extracted workbook row first. This is the lossless source-of-truth layer.
  const rawGroups=[
    ['STOCK_SNAPSHOT',source.stockSnapshots,'CLOSING'],['DAILY_PURCHASE_SOURCE',source.dailyPurchases,'Daily Purchese'],
    ['SUPPLIER_PURCHASE_SOURCE',source.supplierPurchaseHistory,'Supplier Purchase History'],['CONSUMPTION_SOURCE',source.consumption,'Consumption'],
    ['SALE_SOURCE',source.sales,'Sale & Expense'],['EXPENSE_SOURCE',source.expenses,'Sale & Expense'],['GAS_SOURCE',source.gas,'Gas Details']
  ];
  for(const [type,rows,sheet] of rawGroups)for(let i=0;i<rows.length;i++)await recordRaw(db,canteen.id,type,rows[i],i,sheet);
  for(let i=0;i<source.stockItems.length;i++)await recordRaw(db,canteen.id,'DISCOVERED_STOCK_ITEM',{source:'Workbook extraction',item:source.stockItems[i]},i,'Cross-sheet stock names');
  for(let i=0;i<source.suppliers.length;i++)await recordRaw(db,canteen.id,'DISCOVERED_SUPPLIER',{source:'Workbook extraction',supplier:source.suppliers[i]},i,'Supplier sheets');
  for(let i=0;i<source.sourceNotes.length;i++)await recordRaw(db,canteen.id,'IMPORT_NOTE',{source:'Workbook extraction',note:source.sourceNotes[i]},i,'Import notes');

  // Map only unambiguous rows into operational tables. Ambiguous purchase/supplier
  // overlaps and historical stock effects stay preserved above rather than inventing facts.
  for(let i=0;i<source.sales.length;i++){
    const r=source.sales[i], key=`${r.source}|SALE_IMPORTED|${r.date}|${i}`;
    if((await db.$queryRaw`SELECT 1 FROM "ClientImportRecord" WHERE "canteenId"=${canteen.id}::uuid AND "sourceKey"=${key}`)[0])continue;
    await db.$transaction(async tx=>{let sale=await tx.dailySale.findFirst({where:{saleDate:new Date(r.date),canteenId:canteen.id}});if(!sale)sale=await tx.dailySale.create({data:{canteenId:canteen.id,saleDate:new Date(r.date),notes:`Imported from ${r.source}`,createdById:admin.id}});const current=await tx.dailySaleEntry.findMany({where:{dailySaleId:sale.id}});if(!current.length)for(const e of r.entries)await tx.dailySaleEntry.create({data:{canteenId:canteen.id,dailySaleId:sale.id,category:e.category,channel:e.channel,amount:Math.round(Number(e.amount)*100),rate:e.rate==null?null:Math.round(Number(e.rate)*100),quantity:e.quantity??null}});await tx.$queryRaw`INSERT INTO "ClientImportRecord"("canteenId","sourceKey","sourceWorkbook","sourceSheet","businessDate","recordType",payload,status) VALUES (${canteen.id}::uuid,${key},${r.source},'Sale & Expense',${r.date}::date,'SALE',${JSON.stringify(r)}::jsonb,'IMPORTED')`});
  }
  for(let i=0;i<source.expenses.length;i++){
    const r=source.expenses[i], key=`${r.source}|EXPENSE_IMPORTED|${r.date}|${i}`;
    if((await db.$queryRaw`SELECT 1 FROM "ClientImportRecord" WHERE "canteenId"=${canteen.id}::uuid AND "sourceKey"=${key}`)[0])continue;
    await db.$transaction(async tx=>{await tx.$queryRaw`INSERT INTO "ManualExpense"("canteenId","expenseDate",category,amount,reference,notes,"createdById") VALUES (${canteen.id}::uuid,${r.date}::date,${clean(r.category)},${r.amount},${`Workbook ${r.source}`},${`Imported from ${r.sheet||'Sale & Expense'}`},${admin.id}::uuid)`;await tx.$queryRaw`INSERT INTO "ClientImportRecord"("canteenId","sourceKey","sourceWorkbook","sourceSheet","businessDate","recordType",payload,status) VALUES (${canteen.id}::uuid,${key},${r.source},${r.sheet||'Sale & Expense'},${r.date}::date,'EXPENSE',${JSON.stringify(r)}::jsonb,'IMPORTED')`});
  }
  for(let i=0;i<source.gas.length;i++){
    const r=source.gas[i], key=`${r.source}|GAS_IMPORTED|${r.date}|${i}`;
    if((await db.$queryRaw`SELECT 1 FROM "ClientImportRecord" WHERE "canteenId"=${canteen.id}::uuid AND "sourceKey"=${key}`)[0])continue;
    await db.$transaction(async tx=>{await tx.$queryRaw`INSERT INTO "GasMovement"("canteenId","movementDate",direction,quantity,unit,rate,amount,reference,notes,"createdById") VALUES (${canteen.id}::uuid,${r.date}::date,${r.direction},${r.quantity},${r.unit},${r.rate},${r.amount},${`Workbook ${r.source}`},'Historical client workbook import',${admin.id}::uuid)`;await tx.$queryRaw`INSERT INTO "ClientImportRecord"("canteenId","sourceKey","sourceWorkbook","sourceSheet","businessDate","recordType",payload,status) VALUES (${canteen.id}::uuid,${key},${r.source},'Gas Details',${r.date}::date,'GAS',${JSON.stringify(r)}::jsonb,'IMPORTED')`});
  }
  return {canteen,counts:{stockMaster:source.stockMaster.length,sales:source.sales.length,expenses:source.expenses.length,gas:source.gas.length,dailyPurchases:source.dailyPurchases.length,supplierPurchaseHistory:source.supplierPurchaseHistory.length,consumption:source.consumption.length,stockSnapshots:source.stockSnapshots.length}};
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  await connectDB();try{logs.info('Importing client workbook');const result=await importClientWorkbooks();logs.info(result.counts,'Client workbook import complete')}catch(error){logs.error({message:error.message},'Client workbook import failed');throw error}finally{await disconnectDB()}
}
