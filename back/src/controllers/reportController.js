import logs from '../config/logger.js';
import { db } from '../config/db.js';
import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serialize, legacy } from '../db/serialize.js';
import { ApiError } from '../utils/apiError.js';
import { exportRange, writeDailySalesExpense, writeStockConsumption } from '../services/reportExportService.js';

function range(req) {
  const from = req.query.from ? new Date(req.query.from) : new Date(Date.now() - 30 * 86400000);
  const to = req.query.to ? new Date(`${req.query.to}T23:59:59.999Z`) : new Date();
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) throw new ApiError(400, 'Invalid report date range');
  if (from > to) throw new ApiError(400, '`from` must be before `to`');
  return { from, to };
}

async function dashboardImpl(req,res){
 const today=String(req.query.date||new Date().toISOString().slice(0,10)).trim();
 const selectedDate=new Date(`${today}T00:00:00.000Z`);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(today)||Number.isNaN(selectedDate.getTime())||selectedDate.toISOString().slice(0,10)!==today){logs.error({report:'dashboard',date:today},'Invalid dashboard date');throw new ApiError(400,'Invalid dashboard date')}
 logs.info({report:'dashboard',date:today,canteenId:req.canteenId},'Loading dashboard totals by date');
 const [canteen,sales,expenses,purchases,gasExpense,consumption,stock,contract,activity]=await Promise.all([
  db.canteen.findFirst({where:{id:req.canteenId}}),
  db.$queryRaw`SELECT COALESCE(sum(e.amount),0) revenue,COALESCE(sum(e.amount) FILTER(WHERE e.channel='CASH'),0) cash,COALESCE(sum(e.amount) FILTER(WHERE e.channel='UPI'),0) upi,COALESCE(sum(e.amount) FILTER(WHERE e.channel='BILL_TO_COMPANY'),0) "billToCompany",COALESCE(sum(e.amount) FILTER(WHERE e.channel='STC'),0) stc,COALESCE(sum(e.amount) FILTER(WHERE e.channel='OTHER'),0) other FROM "DailySale" s JOIN "DailySaleEntry" e ON e."dailySaleId"=s.id WHERE s."canteenId"=${req.canteenId}::uuid AND s."saleDate"=${today}::date`,
  db.$queryRaw`SELECT COALESCE(sum(amount),0) total FROM "ManualExpense" WHERE "canteenId"=${req.canteenId}::uuid AND status='ACTIVE' AND "expenseDate"=${today}::date`,
  db.$queryRaw`SELECT COALESCE(sum(total),0) total,COALESCE(sum("balanceDue"),0) "balanceDue" FROM "Purchase" WHERE "canteenId"=${req.canteenId}::uuid AND status<>'CANCELLED' AND "purchaseDate"::date=${today}::date`,
  db.$queryRaw`SELECT COALESCE(sum(amount),0) total FROM "GasMovement" WHERE "canteenId"=${req.canteenId}::uuid AND direction='INWARD' AND "movementDate"=${today}::date`,
  db.$queryRaw`SELECT COALESCE(sum(("aQty"+"bQty"+"cQty")*rate),0) total FROM "DailyConsumption" WHERE "canteenId"=${req.canteenId}::uuid AND status='ACTIVE' AND "consumptionDate"=${today}::date`,
  db.$queryRaw`SELECT count(*)::int "itemCount",count(*) FILTER(WHERE COALESCE(i."reorderLevel",0)>0 AND x.qty<=i."reorderLevel")::int "lowStock",COALESCE(sum(x.value),0) "stockValue" FROM "Ingredient" i LEFT JOIN LATERAL (SELECT COALESCE(sum(b.quantity),0) qty,COALESCE(sum(b.quantity*COALESCE(NULLIF(b."unitCost",0),i."costPerBaseUnit",0)),0) value FROM "IngredientBatch" b WHERE b."ingredientId"=i.id AND b."canteenId"=i."canteenId" AND b.active=true AND b.quantity>0) x ON true WHERE i."canteenId"=${req.canteenId}::uuid AND i.active=true`,
  db.$queryRaw`SELECT id,"contractNumber",title,status,"endDate",GREATEST(("endDate"::date-${today}::date),0) "daysRemaining" FROM "Contract" WHERE "canteenId"=${req.canteenId}::uuid AND status='ACTIVE' ORDER BY "endDate" ASC LIMIT 1`,
  db.$queryRaw`SELECT a."entityType",a.action,a.reason,a."createdAt",u.name "createdByName" FROM "OperationalAuditLog" a LEFT JOIN "User" u ON u.id=a."createdById" WHERE a."canteenId"=${req.canteenId}::uuid ORDER BY a."createdAt" DESC LIMIT 8`
 ]);
 const x=sales[0]||{},st=stock[0]||{};
 res.json({success:true,data:serialize({today,canteen:{id:canteen?.id,name:canteen?.name,siteName:canteen?.siteName},summary:{todaySales:x.revenue||0,cashSales:x.cash||0,upiSales:x.upi||0,billToCompanySales:x.billToCompany||0,stcSales:x.stc||0,otherSales:x.other||0,todayExpenses:expenses[0]?.total||0,todayPurchases:purchases[0]?.total||0,todayUnpaidPurchases:purchases[0]?.balanceDue||0,todayGasExpense:gasExpense[0]?.total||0,todayConsumptionCost:consumption[0]?.total||0,currentStockItems:st.itemCount||0,lowStock:st.lowStock||0,stockValue:st.stockValue||0},contract:contract[0]||null,recentActivity:activity})});
}

async function salesImpl(req,res){
  const {from,to}=range(req);
  const rows=await db.$queryRaw`
    SELECT to_char(s."saleDate",'YYYY-MM-DD') AS date,
      COALESCE(sum(e.amount) FILTER (WHERE e.channel='CASH'),0) AS cash,
      COALESCE(sum(e.amount) FILTER (WHERE e.channel='UPI'),0) AS upi,
      COALESCE(sum(e.amount) FILTER (WHERE e.channel='BILL_TO_COMPANY'),0) AS "billToCompany",
      COALESCE(sum(e.amount) FILTER (WHERE e.channel='STC'),0) AS stc,
      COALESCE(sum(e.amount) FILTER (WHERE e.channel='OTHER'),0) AS other,
      COALESCE(sum(e.amount),0) AS revenue
    FROM "DailySale" s JOIN "DailySaleEntry" e ON e."dailySaleId"=s.id
    WHERE s."canteenId"=${req.canteenId} AND s."saleDate" BETWEEN ${from} AND ${to}
    GROUP BY s."saleDate" ORDER BY s."saleDate"`;
  res.json({success:true,data:serialize({from,to,rows})});
}

// Kept only for backward compatibility with historical restaurant-style data.
// New operational reporting does not depend on Order/OrderItem/KOT/invoice records.
export async function topFoods(req,res){
  const {from,to}=range(req);
  const rows=await db.$queryRaw`SELECT oi."foodId" AS _id,min(oi.name) AS name,sum(oi.quantity)::int AS quantity,COALESCE(sum(oi.total),0) AS sales FROM "OrderItem" oi JOIN "Order" o ON o.id=oi."orderId" WHERE o."canteenId"=${req.canteenId} AND o.status<>'CANCELLED' AND o."createdAt" BETWEEN ${from} AND ${to} GROUP BY oi."foodId" ORDER BY quantity DESC LIMIT 10`;
  res.json({success:true,data:{from,to,foods:serialize(rows),legacy:true}});
}

export async function inventory(req, res) {
  // Keep the existing response shape, but let PostgreSQL perform valuation and
  // low-stock classification instead of loading rows and aggregating in Node.
  const [items, totals] = await Promise.all([
    db.$queryRaw`
      SELECT i.id, i."foodId", i.quantity, i.unit, i."reorderLevel",
             i."lastUpdatedById", i."updatedAtStock", i."createdAt", i."updatedAt",
             jsonb_build_object('id', f.id, '_id', f.id, 'name', f.name, 'price', f.price) AS food,
             (i.quantity <= i."reorderLevel") AS "isLowStock"
      FROM "Inventory" i
      JOIN "Food" f ON f.id = i."foodId"
      WHERE i."canteenId"=${req.canteenId}
      ORDER BY i.quantity ASC`,
    db.$queryRaw`
      SELECT COALESCE(sum(i.quantity), 0) AS "totalUnits",
             COALESCE(sum(i.quantity * f.price), 0) AS "stockValue",
             count(*) FILTER (WHERE i.quantity <= i."reorderLevel")::int AS "lowStockCount"
      FROM "Inventory" i JOIN "Food" f ON f.id = i."foodId" WHERE i."canteenId"=${req.canteenId}`,
  ]);

  const rows = serialize(items).map((row) => legacy(row, { food: 'food' }));
  const lowStock = rows.filter((row) => row.isLowStock).map(({ isLowStock, ...row }) => row);
  const cleanRows = rows.map(({ isLowStock, ...row }) => row);
  const aggregate = totals[0] || {};

  res.json({ success: true, data: serialize({
    rows: cleanRows,
    lowStock,
    totalUnits: aggregate.totalUnits || 0,
    stockValue: aggregate.stockValue || 0,
  }) });
}

// Day Book keeps accounting cash/manual/gas expenses separate from stock consumption cost.
// Consumption cost is operational information and unpaid purchases are shown as open dues.
async function dayBookImpl(req,res){
  const {from,to}=range(req);
  logs.info({report:'dayBook',from,to,canteenId:req.canteenId},'Loading day book totals by date range');
  const [saleRows,expenseRows,gasRows,purchaseRows,consumptionRows]=await Promise.all([
    db.$queryRaw`SELECT to_char(s."saleDate",'YYYY-MM-DD') AS date,
      COALESCE(sum(e.amount) FILTER (WHERE e.channel='CASH'),0) AS cash,
      COALESCE(sum(e.amount) FILTER (WHERE e.channel='UPI'),0) AS upi,
      COALESCE(sum(e.amount) FILTER (WHERE e.channel='BILL_TO_COMPANY'),0) AS "billToCompany",
      COALESCE(sum(e.amount) FILTER (WHERE e.channel='STC'),0) AS stc,
      COALESCE(sum(e.amount) FILTER (WHERE e.channel='OTHER'),0) AS other,
      COALESCE(sum(e.amount),0) AS sales
      FROM "DailySale" s JOIN "DailySaleEntry" e ON e."dailySaleId"=s.id
      WHERE s."canteenId"=${req.canteenId}::uuid AND s."saleDate" BETWEEN ${from} AND ${to}
      GROUP BY s."saleDate" ORDER BY s."saleDate"`,
    db.$queryRaw`SELECT to_char(e."expenseDate",'YYYY-MM-DD') AS date,
      COALESCE(sum(e.amount),0) AS "manualExpenses",
      jsonb_agg(jsonb_build_object('category',e.category,'amount',e.amount,'paymentMode',e."paymentMode",'reference',e.reference,'notes',e.notes) ORDER BY e."createdAt") AS expenses
      FROM "ManualExpense" e WHERE e.status='ACTIVE' AND e."canteenId"=${req.canteenId}::uuid AND e."expenseDate" BETWEEN ${from} AND ${to}
      GROUP BY e."expenseDate" ORDER BY e."expenseDate"`,
    db.$queryRaw`SELECT to_char(g."movementDate",'YYYY-MM-DD') AS date,
      COALESCE(sum(g.amount),0) AS "gasExpense"
      FROM "GasMovement" g WHERE g."canteenId"=${req.canteenId}::uuid AND g.direction='INWARD' AND g."movementDate" BETWEEN ${from} AND ${to}
      GROUP BY g."movementDate" ORDER BY g."movementDate"`,
    db.$queryRaw`SELECT to_char(p."purchaseDate",'YYYY-MM-DD') AS date,
      COALESCE(sum(p.total),0) AS "purchaseValue",
      COALESCE(sum(p."balanceDue"),0) AS "unpaidPurchases"
      FROM "Purchase" p WHERE p."canteenId"=${req.canteenId}::uuid AND p.status<>'CANCELLED' AND p."purchaseDate" BETWEEN ${from} AND ${to}
      GROUP BY p."purchaseDate" ORDER BY p."purchaseDate"`,
    db.$queryRaw`SELECT to_char(c."consumptionDate",'YYYY-MM-DD') AS date,
      COALESCE(sum((c."aQty"+c."bQty"+c."cQty")*c.rate),0) AS "consumptionCost"
      FROM "DailyConsumption" c WHERE c."canteenId"=${req.canteenId}::uuid AND c.status='ACTIVE' AND c."consumptionDate" BETWEEN ${from} AND ${to}
      GROUP BY c."consumptionDate" ORDER BY c."consumptionDate"`
  ]);
  const byDate=new Map();
  const row=d=>{if(!byDate.has(d))byDate.set(d,{date:d,cash:0,upi:0,billToCompany:0,stc:0,other:0,sales:0,manualExpenses:0,gasExpense:0,purchaseValue:0,unpaidPurchases:0,consumptionCost:0,expenses:[]});return byDate.get(d)};
  for(const x of saleRows)Object.assign(row(x.date),{cash:Number(x.cash),upi:Number(x.upi),billToCompany:Number(x.billToCompany),stc:Number(x.stc),other:Number(x.other),sales:Number(x.sales)});
  for(const x of expenseRows)Object.assign(row(x.date),{manualExpenses:Number(x.manualExpenses),expenses:x.expenses||[]});
  for(const x of gasRows)row(x.date).gasExpense=Number(x.gasExpense);
  for(const x of purchaseRows)Object.assign(row(x.date),{purchaseValue:Number(x.purchaseValue),unpaidPurchases:Number(x.unpaidPurchases)});
  for(const x of consumptionRows)row(x.date).consumptionCost=Number(x.consumptionCost);
  const rows=[...byDate.values()].sort((a,b)=>a.date.localeCompare(b.date)).map(x=>({...x,netCashPosition:x.sales-Math.round((x.manualExpenses+x.gasExpense)*100)}));
  const summary=rows.reduce((s,x)=>({cash:s.cash+x.cash,upi:s.upi+x.upi,billToCompany:s.billToCompany+x.billToCompany,stc:s.stc+x.stc,other:s.other+x.other,sales:s.sales+x.sales,manualExpenses:s.manualExpenses+x.manualExpenses,gasExpense:s.gasExpense+x.gasExpense,purchaseValue:s.purchaseValue+x.purchaseValue,unpaidPurchases:s.unpaidPurchases+x.unpaidPurchases,consumptionCost:s.consumptionCost+x.consumptionCost,netCashPosition:s.netCashPosition+x.netCashPosition}),{cash:0,upi:0,billToCompany:0,stc:0,other:0,sales:0,manualExpenses:0,gasExpense:0,purchaseValue:0,unpaidPurchases:0,consumptionCost:0,netCashPosition:0});
  res.json({success:true,data:{from,to,rows,summary,accountingNote:'Net cash position uses consolidated sales minus manual expenses and gas expenses. Consumption cost and unpaid purchase due are shown separately.'}});
}


// Cleaner workbook-equivalent operational reporting. All figures are derived from
// the standardized operational modules; workbook columns are not mirrored as input fields.
async function operationalImpl(req,res){
  const {from,to}=range(req); const cid=req.canteenId||null; const all=Boolean(req.reportAllCanteens);
  // Each statement is server-owned. The scope clause is selected from two fixed
  // alternatives, while all dates and canteen IDs remain positional parameters.
  const q=async(sql)=>db.$queryRawSql(sql,all?[from,to]:[from,to,cid]);
  const scope=a=>all?'TRUE':`${a}.\"canteenId\"=$3::uuid`;
  const [closing,movements,purchases,suppliers,gas,consumption,sales,expenses,adjustments,stockValueRows]=await Promise.all([
    q(`SELECT to_char(d.day,'YYYY-MM-DD') date,i.name AS \"itemName\",i.\"baseUnit\" unit,c.name AS \"canteenName\",
      COALESCE(sum(l.quantity) FILTER(WHERE COALESCE(l.\"movementDate\",l.\"createdAt\"::date)<d.day),0) opening,
      COALESCE(sum(l.quantity) FILTER(WHERE COALESCE(l.\"movementDate\",l.\"createdAt\"::date)=d.day AND l.type='PURCHASE'),0) received,
      COALESCE(sum(-l.quantity) FILTER(WHERE COALESCE(l.\"movementDate\",l.\"createdAt\"::date)=d.day AND l.type IN ('SALE_CONSUMPTION','PRODUCTION_CONSUMPTION')),0) consumed,
      COALESCE(sum(l.quantity) FILTER(WHERE COALESCE(l.\"movementDate\",l.\"createdAt\"::date)=d.day AND l.type='ADJUSTMENT'),0) adjustment,
      COALESCE(sum(l.quantity) FILTER(WHERE COALESCE(l.\"movementDate\",l.\"createdAt\"::date)<=d.day),0) closing
      FROM generate_series($1::date,$2::date,'1 day') d(day) CROSS JOIN \"Ingredient\" i JOIN \"Canteen\" c ON c.id=i.\"canteenId\" LEFT JOIN \"IngredientLedger\" l ON l.\"ingredientId\"=i.id AND l.\"canteenId\"=i.\"canteenId\"
      WHERE ${scope('i')} AND i.active=true GROUP BY d.day,i.id,i.name,i.\"baseUnit\",c.name HAVING COALESCE(sum(abs(l.quantity)),0)>0 ORDER BY d.day DESC,i.name`),
    q(`SELECT to_char(COALESCE(l.\"movementDate\",l.\"createdAt\"::date),'YYYY-MM-DD') date,i.name AS \"itemName\",l.type,l.quantity,l.unit,l.note,c.name AS \"canteenName\"
      FROM \"IngredientLedger\" l JOIN \"Ingredient\" i ON i.id=l.\"ingredientId\" JOIN \"Canteen\" c ON c.id=l.\"canteenId\" WHERE ${scope('l')} AND COALESCE(l.\"movementDate\",l.\"createdAt\"::date) BETWEEN $1::date AND $2::date ORDER BY date DESC,l.\"createdAt\" DESC LIMIT 3000`),
    q(`SELECT to_char(p.\"purchaseDate\",'YYYY-MM-DD') date,p.\"purchaseNo\",p.\"invoiceNo\",s.name supplier,p.subtotal,p.tax,p.\"otherCharges\",p.discount,p.total,p.\"amountPaid\",p.\"balanceDue\",p.status,c.name AS \"canteenName\" FROM \"Purchase\" p LEFT JOIN \"Supplier\" s ON s.id=p.\"supplierId\" JOIN \"Canteen\" c ON c.id=p.\"canteenId\" WHERE ${scope('p')} AND p.\"purchaseDate\" BETWEEN $1 AND $2 ORDER BY p.\"purchaseDate\" DESC`),
    q(`SELECT s.name supplier,count(p.id)::int purchases,COALESCE(sum(p.total),0) total,COALESCE(sum(p.\"balanceDue\"),0) \"balanceDue\" FROM \"Purchase\" p JOIN \"Supplier\" s ON s.id=p.\"supplierId\" WHERE ${scope('p')} AND p.\"purchaseDate\" BETWEEN $1 AND $2 AND p.status<>'CANCELLED' GROUP BY s.id,s.name ORDER BY total DESC`),
    q(`SELECT to_char(g.\"movementDate\",'YYYY-MM-DD') date,g.direction,g.quantity,g.unit,g.rate,g.amount,g.reference,g.notes,c.name AS \"canteenName\" FROM \"GasMovement\" g JOIN \"Canteen\" c ON c.id=g.\"canteenId\" WHERE ${scope('g')} AND g.\"movementDate\" BETWEEN $1::date AND $2::date ORDER BY g.\"movementDate\" DESC,g.\"createdAt\" DESC`),
    q(`SELECT to_char(x.\"consumptionDate\",'YYYY-MM-DD') date,i.name AS \"itemName\",i.\"baseUnit\" unit,x.rate,x.\"aQty\",x.\"bQty\",x.\"cQty\",x.\"aQty\"*x.rate AS \"aAmount\",x.\"bQty\"*x.rate AS \"bAmount\",x.\"cQty\"*x.rate AS \"cAmount\",(x.\"aQty\"+x.\"bQty\"+x.\"cQty\") AS \"totalQty\",(x.\"aQty\"+x.\"bQty\"+x.\"cQty\")*x.rate AS \"totalAmount\",c.name AS \"canteenName\" FROM \"DailyConsumption\" x JOIN \"Ingredient\" i ON i.id=x.\"ingredientId\" JOIN \"Canteen\" c ON c.id=x.\"canteenId\" WHERE ${scope('x')} AND x.status='ACTIVE' AND x.\"consumptionDate\" BETWEEN $1::date AND $2::date ORDER BY x.\"consumptionDate\" DESC,i.name`),
    q(`SELECT to_char(s.\"saleDate\",'YYYY-MM-DD') date,e.category,e.\"itemName\",e.channel,e.amount,e.quantity,e.rate,c.name AS \"canteenName\" FROM \"DailySale\" s JOIN \"DailySaleEntry\" e ON e.\"dailySaleId\"=s.id JOIN \"Canteen\" c ON c.id=s.\"canteenId\" WHERE ${scope('s')} AND s.\"saleDate\" BETWEEN $1::date AND $2::date ORDER BY s.\"saleDate\" DESC,e.\"itemName\",e.channel`),
    q(`SELECT to_char(e.\"expenseDate\",'YYYY-MM-DD') date,e.category,e.amount,e.\"paymentMode\",e.reference,e.notes,e.status,c.name AS \"canteenName\" FROM \"ManualExpense\" e JOIN \"Canteen\" c ON c.id=e.\"canteenId\" WHERE ${scope('e')} AND e.\"expenseDate\" BETWEEN $1::date AND $2::date ORDER BY e.\"expenseDate\" DESC,e.\"createdAt\" DESC`),
    q(`SELECT to_char(COALESCE(l.\"movementDate\",l.\"createdAt\"::date),'YYYY-MM-DD') date,i.name AS \"itemName\",CASE WHEN l.quantity>=0 THEN 'INCREASE' ELSE 'DECREASE' END direction,abs(l.quantity) quantity,l.unit,l.\"adjustmentReason\" reason,l.\"adjustmentNotes\" notes,c.name AS \"canteenName\" FROM \"IngredientLedger\" l JOIN \"Ingredient\" i ON i.id=l.\"ingredientId\" JOIN \"Canteen\" c ON c.id=l.\"canteenId\" WHERE ${scope('l')} AND l.type='ADJUSTMENT' AND COALESCE(l.\"movementDate\",l.\"createdAt\"::date) BETWEEN $1::date AND $2::date ORDER BY date DESC,l.\"createdAt\" DESC`),
    db.$queryRawSql(`SELECT COALESCE(sum(b.quantity*COALESCE(NULLIF(b."unitCost",0),i."costPerBaseUnit",0)),0) "stockValue" FROM "IngredientBatch" b JOIN "Ingredient" i ON i.id=b."ingredientId" WHERE b.active=true AND b.quantity>0 AND ${all?'TRUE':'b."canteenId"=$1::uuid'}`,all?[]:[cid])
  ]);
  const n=v=>Number(v||0); const mapNums=(rows,keys)=>rows.map(r=>{const x={...r};for(const k of keys)if(x[k]!=null)x[k]=n(x[k]);return x});
  const saleRows=mapNums(sales,['amount','quantity','rate']);
  const activePurchases=purchases.filter(x=>x.status!=='CANCELLED');
  const summary={sales:saleRows.reduce((a,x)=>a+x.amount,0),cashSales:saleRows.filter(x=>x.channel==='CASH').reduce((a,x)=>a+x.amount,0),upiSales:saleRows.filter(x=>x.channel==='UPI').reduce((a,x)=>a+x.amount,0),billToCompany:saleRows.filter(x=>x.channel==='BILL_TO_COMPANY').reduce((a,x)=>a+x.amount,0),stcSales:saleRows.filter(x=>x.channel==='STC').reduce((a,x)=>a+x.amount,0),otherSales:saleRows.filter(x=>x.channel==='OTHER').reduce((a,x)=>a+x.amount,0),manualExpenses:expenses.filter(x=>x.status==='ACTIVE').reduce((a,x)=>a+n(x.amount),0),gasExpense:gas.filter(x=>x.direction==='INWARD').reduce((a,x)=>a+n(x.amount),0),consumptionCost:consumption.reduce((a,x)=>a+n(x.totalAmount),0),purchases:activePurchases.reduce((a,x)=>a+n(x.total),0),unpaidPurchases:activePurchases.reduce((a,x)=>a+n(x.balanceDue),0),stockValue:n(stockValueRows[0]?.stockValue)};
  summary.netPosition=summary.sales-Math.round((summary.manualExpenses+summary.gasExpense+summary.consumptionCost)*100);
  res.json({success:true,data:{from,to,scope:all?'ALL_CANTEENS':'SELECTED_CANTEEN',summary,closing:mapNums(closing,['opening','received','consumed','adjustment','closing']),stockMovements:mapNums(movements,['quantity']),purchases:mapNums(purchases,['subtotal','tax','otherCharges','discount','total','amountPaid','balanceDue']),supplierPurchases:mapNums(suppliers,['purchases','total','balanceDue']),gas:mapNums(gas,['quantity','rate','amount']),consumption:mapNums(consumption,['rate','aQty','bQty','cQty','aAmount','bAmount','cAmount','totalQty','totalAmount']),sales:saleRows,expenses:mapNums(expenses,['amount']),adjustments:mapNums(adjustments,['quantity']),accountingNote:'Manual and gas expenses are included in Day Book net position. Consumption cost and unpaid purchases are reported separately.'}});
}

export async function exportWorkbook(req,res){
  const {from,to,days}=exportRange(req.query);
  const type=String(req.query.type||'').trim();
  const writers={daily_sales_expense:writeDailySalesExpense,stock_consumption:writeStockConsumption};
  const write=writers[type];
  if(!write)throw new ApiError(400,'Choose a supported Excel export type');
  const temporaryDirectory=await mkdtemp(join(tmpdir(),'canteen-report-'));
  const filename=`${type}-${from}-to-${to}.xlsx`;
  const filePath=join(temporaryDirectory,filename);
  try{
    // Generate to disk first. A completed file can be sent with Content-Length,
    // avoiding interrupted chunked downloads even for a large workbook.
    await write(createWriteStream(filePath),{canteenId:req.canteenId,from,to,days});
  }catch(error){
    await rm(temporaryDirectory,{recursive:true,force:true});
    throw error;
  }
  res.setHeader('Cache-Control','no-store, no-transform');
  res.download(filePath,filename,async error=>{
    await rm(temporaryDirectory,{recursive:true,force:true}).catch(()=>{});
    if(error&&!res.headersSent)res.status(500).json({success:false,message:'Unable to download the Excel export'});
  });
}

export const dashboard=async(req,res)=>{logs.info({report:'dashboard'},'Loading sales report');try{return await dashboardImpl(req,res)}catch(error){logs.error({report:'dashboard',message:error.message},'Sales report failed');throw error}};

export const sales=async(req,res)=>{logs.info({report:'sales'},'Loading sales report');try{return await salesImpl(req,res)}catch(error){logs.error({report:'sales',message:error.message},'Sales report failed');throw error}};

export const dayBook=async(req,res)=>{logs.info({report:'dayBook'},'Loading sales report');try{return await dayBookImpl(req,res)}catch(error){logs.error({report:'dayBook',message:error.message},'Sales report failed');throw error}};

export const operational=async(req,res)=>{logs.info({report:'operational'},'Loading sales report');try{return await operationalImpl(req,res)}catch(error){logs.error({report:'operational',message:error.message},'Sales report failed');throw error}};
