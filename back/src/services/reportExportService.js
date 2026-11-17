import ExcelJS from 'exceljs';
import logs from '../config/logger.js';
import { db } from '../config/db.js';
import { ApiError } from '../utils/apiError.js';

const MAX_DAYS = 366;
const n = (value) => Number(value || 0);
const key = (value) => String(value || '').trim().replace(/\s+/g, ' ').toUpperCase();
const asDate = (value) => new Date(`${value}T00:00:00.000Z`);
const dateKey = (value) => new Date(value).toISOString().slice(0, 10);
const dateLabel = (value) => new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(asDate(value));

export function exportRange(query) {
  const from = String(query.from || '').trim();
  const to = String(query.to || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new ApiError(400, 'Choose a valid From and To date for the export');
  if (from > to) throw new ApiError(400, 'From date cannot be after To date');
  const days = [];
  for (let cursor = asDate(from), end = asDate(to); cursor <= end; cursor.setUTCDate(cursor.getUTCDate() + 1)) days.push(cursor.toISOString().slice(0, 10));
  if (days.length > MAX_DAYS) throw new ApiError(400, `Excel exports are limited to ${MAX_DAYS} days at a time`);
  return { from, to, days };
}

function configureSheet(sheet) {
  sheet.properties.defaultRowHeight = 18;
  sheet.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
}

function styleHeader(row, fill = '1F4E78') {
  row.eachCell({ includeEmpty: true }, (cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = { bottom: { style: 'thin', color: { argb: 'FFB8C6D1' } } };
  });
}

function styleTitle(sheet, title, canteenName, from, to, endColumn) {
  sheet.mergeCells(1, 1, 1, endColumn); sheet.getCell(1, 1).value = title;
  sheet.mergeCells(2, 1, 2, endColumn); sheet.getCell(2, 1).value = canteenName || 'Selected canteen';
  sheet.mergeCells(3, 1, 3, endColumn); sheet.getCell(3, 1).value = `${dateLabel(from)} to ${dateLabel(to)}`;
  for (const row of [1, 2, 3]) { const cell = sheet.getCell(row, 1); cell.font = { bold: true, size: row === 1 ? 15 : 11, color: { argb: row === 1 ? 'FFFFFFFF' : 'FF1F2937' } }; cell.alignment = { horizontal: 'center' }; }
  sheet.getCell(1, 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF17365D' } };
}

function finishWorkbook(workbook) { return workbook.commit(); }

async function canteenName(canteenId) {
  const rows = await db.$queryRawSql('SELECT name, "siteName" FROM "Canteen" WHERE id=$1::uuid', [canteenId]);
  return rows[0] ? [rows[0].name, rows[0].siteName].filter(Boolean).join(' — ') : 'Selected canteen';
}

function downloadName(prefix, from, to) { return `${prefix}-${from}-to-${to}.xlsx`; }

export async function writeDailySalesExpense(output,{canteenId,from,to,days}){
 logs.info({canteenId,from,to},'Exporting daily sales payment rows');
 try{
  const [name,sales,expenses]=await Promise.all([
   canteenName(canteenId),
   db.$queryRawSql('SELECT to_char(s."saleDate",\'YYYY-MM-DD\') date,e.category,e."itemName",e.channel,e.amount,e.quantity,e.rate FROM "DailySale" s JOIN "DailySaleEntry" e ON e."dailySaleId"=s.id WHERE s."canteenId"=$3::uuid AND s."saleDate" BETWEEN $1::date AND $2::date ORDER BY s."saleDate",e.position,e."createdAt",e.id',[from,to,canteenId]),
   db.$queryRawSql('SELECT to_char("expenseDate",\'YYYY-MM-DD\') date,category,amount FROM "ManualExpense" WHERE "canteenId"=$3::uuid AND status=\'ACTIVE\' AND "expenseDate" BETWEEN $1::date AND $2::date',[from,to,canteenId])
  ]);
  const workbook=new ExcelJS.stream.xlsx.WorkbookWriter({stream:output,useStyles:true,useSharedStrings:false});
  const sheet=workbook.addWorksheet('Daily Sales & Expense');
  configureSheet(sheet);
  const categories=[...new Set(['Breakfast','Lunch','Snacks','Dinner','Extra Food','Other',...sales.map(row=>row.category)])];
  const modes=[['CASH','Cash'],['UPI','UPI'],['BILL_TO_COMPANY','BTC'],['STC','STC (Monthly Payment)'],['OTHER','Other']];
  const expenseCategories=['GROCERY','VEG.','GAS','FUEL','Other'];
  const headers=['Date',...modes.flatMap(([,label])=>[...categories.map(category=>label+' - '+category),label+' Total']),'Total Sales',...expenseCategories.map(category=>'Expense - '+category),'Manual Expenses','Net Position'];
  styleTitle(sheet,'DAILY SALE & EXPENSE REPORT',name,from,to,headers.length);
  sheet.getRow(5).values=headers;styleHeader(sheet.getRow(5));
  const amounts=new Map(),expenseTotals=new Map(),expenseBreakdown=new Map();
  for(const row of sales){const key=JSON.stringify([row.date,row.channel,row.category]);amounts.set(key,(amounts.get(key)||0)+n(row.amount))}
  for(const row of expenses){expenseTotals.set(row.date,(expenseTotals.get(row.date)||0)+n(row.amount));const raw=key(row.category);const category=raw.includes('GROCERY')?'GROCERY':raw.includes('VEG')?'VEG.':raw.includes('GAS')?'GAS':raw.includes('FUEL')?'FUEL':'Other';const k=JSON.stringify([row.date,category]);expenseBreakdown.set(k,(expenseBreakdown.get(k)||0)+n(row.amount))}
  const grand=new Array(headers.length-1).fill(0);
  for(const day of days){
   let total=0;const values=[dateLabel(day)];
   for(const [mode] of modes){let subtotal=0;for(const category of categories){const value=(amounts.get(JSON.stringify([day,mode,category]))||0)/100;values.push(value);subtotal+=value}values.push(subtotal);total+=subtotal}
   const expense=expenseTotals.get(day)||0;values.push(total,...expenseCategories.map(category=>expenseBreakdown.get(JSON.stringify([day,category]))||0),expense,total-expense);
   values.slice(1).forEach((value,index)=>{grand[index]+=value});
   sheet.addRow(values).eachCell((cell,index)=>{if(index>1)cell.numFmt='#,##0.00'});
  }
  sheet.addRow(['Grand Total',...grand]).eachCell((cell,index)=>{cell.font={bold:true};if(index>1)cell.numFmt='#,##0.00'});
  for(let column=1;column<=headers.length;column++)sheet.getColumn(column).width=20;
  const detail=workbook.addWorksheet('Sales Details');
  detail.columns=[{header:'Date',key:'date',width:15},{header:'Food Item',key:'itemName',width:24},{header:'Category',key:'category',width:20},{header:'Rate (INR)',key:'rate',width:18},{header:'Qty',key:'quantity',width:14},{header:'Amount (INR)',key:'amount',width:18},{header:'Payment Mode',key:'mode',width:25}];
  styleHeader(detail.getRow(1));
  for(const row of sales)detail.addRow({date:dateLabel(row.date),itemName:row.itemName||row.category,category:row.category,rate:row.rate==null?null:n(row.rate)/100,quantity:row.quantity==null?null:n(row.quantity),amount:n(row.amount)/100,mode:modes.find(([mode])=>mode===row.channel)?.[1]||row.channel});
  detail.getColumn('rate').numFmt='#,##0.00';detail.getColumn('amount').numFmt='#,##0.00';detail.getColumn('quantity').numFmt='#,##0.###';
  await finishWorkbook(workbook);
  logs.info({rows:sales.length},'Daily sales workbook completed');
  return downloadName('daily-sales-expense',from,to);
 }catch(error){logs.error({message:error.message},'Daily sales export failed');throw error}
}
export async function writeStockConsumption(output, { canteenId, from, to, days }) {
  const fixedColumns = 6, dayWidth = 7, totalColumns = fixedColumns + (days.length * dayWidth) + 6;
  const [name, ingredients, opening, purchases, consumption, closing] = await Promise.all([
    canteenName(canteenId),
    db.$queryRawSql('SELECT id,name,"baseUnit",COALESCE("costPerBaseUnit",0) rate FROM "Ingredient" WHERE "canteenId"=$1::uuid AND active=true ORDER BY name', [canteenId]),
    db.$queryRawSql(`SELECT "ingredientId" id,COALESCE(sum(quantity),0) quantity FROM "IngredientLedger" WHERE "canteenId"=$2::uuid AND COALESCE("movementDate","createdAt"::date)<$1::date GROUP BY "ingredientId"`, [from, canteenId]),
    db.$queryRawSql(`SELECT "ingredientId" id,to_char(COALESCE("movementDate","createdAt"::date),'YYYY-MM-DD') date,COALESCE(sum(quantity),0) quantity FROM "IngredientLedger" WHERE "canteenId"=$3::uuid AND type='PURCHASE' AND COALESCE("movementDate","createdAt"::date) BETWEEN $1::date AND $2::date GROUP BY "ingredientId",COALESCE("movementDate","createdAt"::date)`, [from, to, canteenId]),
    db.$queryRawSql(`SELECT "ingredientId" id,to_char("consumptionDate",'YYYY-MM-DD') date,rate,"aQty","bQty","cQty" FROM "DailyConsumption" WHERE "canteenId"=$3::uuid AND status='ACTIVE' AND "consumptionDate" BETWEEN $1::date AND $2::date`, [from, to, canteenId]),
    db.$queryRawSql(`SELECT "ingredientId" id,COALESCE(sum(quantity),0) quantity FROM "IngredientLedger" WHERE "canteenId"=$2::uuid AND COALESCE("movementDate","createdAt"::date)<=$1::date GROUP BY "ingredientId"`, [to, canteenId]),
  ]);
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: output, useStyles: true, useSharedStrings: false });
  const sheet = workbook.addWorksheet('Stock Consumption', { views: [{ state: 'frozen', xSplit: fixedColumns, ySplit: 6 }] });
  configureSheet(sheet); styleTitle(sheet, 'STOCK CONSUMPTION & BALANCE REPORT', name, from, to, totalColumns);
  const baseHeaders = ['S.No.', 'Item Name', 'UOM', 'Opening Qty', 'Purchase Qty', 'Rate'];
  baseHeaders.forEach((header, index) => { sheet.mergeCells(5, index + 1, 6, index + 1); sheet.getCell(5, index + 1).value = header; });
  let column = fixedColumns + 1;
  for (const day of days) { sheet.mergeCells(5, column, 5, column + dayWidth - 1); sheet.getCell(5, column).value = dateLabel(day); ['A Qty', 'A Amt', 'B Qty', 'B Amt', 'C Qty', 'C Amt', 'Total Amt'].forEach((header, offset) => { sheet.getCell(6, column + offset).value = header; }); column += dayWidth; }
  const endingHeaders = ['Consumed Qty', 'Consumed Amt', 'Available Qty', 'Available Amt', 'Balance Qty', 'Balance Amt'];
  endingHeaders.forEach((header, offset) => { sheet.mergeCells(5, column + offset, 6, column + offset); sheet.getCell(5, column + offset).value = header; });
  styleHeader(sheet.getRow(5)); styleHeader(sheet.getRow(6), '38678F');
  const openingByItem = new Map(opening.map((row) => [row.id, n(row.quantity)])); const closingByItem = new Map(closing.map((row) => [row.id, n(row.quantity)]));
  const purchasesByItem = new Map(); for (const row of purchases) { const bucket = purchasesByItem.get(row.id) || new Map(); bucket.set(row.date, n(bucket.get(row.date)) + n(row.quantity)); purchasesByItem.set(row.id, bucket); }
  const consumptionByItem = new Map(); for (const row of consumption) { const bucket = consumptionByItem.get(row.id) || new Map(); bucket.set(row.date, { a: n(row.aQty), b: n(row.bQty), c: n(row.cQty), rate: n(row.rate) }); consumptionByItem.set(row.id, bucket); }
  ingredients.forEach((item, itemIndex) => { const itemPurchases = purchasesByItem.get(item.id) || new Map(); const itemConsumption = consumptionByItem.get(item.id) || new Map(); const openingQty = n(openingByItem.get(item.id)); const purchaseQty = [...itemPurchases.values()].reduce((sum, amount) => sum + amount, 0); const fallbackRate = n(item.rate); let consumedQty = 0, consumedAmount = 0; const values = [itemIndex + 1, item.name, item.baseUnit, openingQty, purchaseQty, fallbackRate]; for (const day of days) { const record = itemConsumption.get(day) || { a: 0, b: 0, c: 0, rate: fallbackRate }; const amountRate = record.rate || fallbackRate; const total = record.a + record.b + record.c; values.push(record.a, record.a * amountRate, record.b, record.b * amountRate, record.c, record.c * amountRate, total * amountRate); consumedQty += total; consumedAmount += total * amountRate; } const availableQty = openingQty + purchaseQty; const balanceQty = n(closingByItem.get(item.id)); values.push(consumedQty, consumedAmount, availableQty, availableQty * fallbackRate, balanceQty, balanceQty * fallbackRate); const row = sheet.addRow(values); row.eachCell((cell, index) => { if (index !== 1 && index !== 2 && index !== 3) cell.numFmt = '#,##0.000'; }); });
  for (const [index, width] of [[1, 8], [2, 28], [3, 10], [4, 13], [5, 14], [6, 12]]) sheet.getColumn(index).width = width; for (let index = fixedColumns + 1; index <= totalColumns; index += 1) sheet.getColumn(index).width = 12;
  await finishWorkbook(workbook);
  return downloadName('stock-consumption-balance', from, to);
}
