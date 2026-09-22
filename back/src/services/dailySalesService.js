import Decimal from 'decimal.js';
import { ApiError } from '../utils/apiError.js';
import logs from '../config/logger.js';

export const SALES_CATEGORIES=['Breakfast','Lunch','Snacks','Dinner','Night','Extra Food'];
const modes=new Set(['CASH','BILL_TO_COMPANY','STC']);
const MAX_MONEY=99999999999999;
function numeric(value,label,{optional=false,integer=false}={}){
  if(value===null||value===undefined||value===''){if(optional)return null;throw new ApiError(400,`${label} is required`)}
  if(!['number','string'].includes(typeof value))throw new ApiError(400,`Invalid ${label}`);
  const n=new Decimal(value);
  if(!n.isFinite()||n.isNegative()||(integer&&!n.isInteger())||n.greaterThan(MAX_MONEY))throw new ApiError(400,`${label} must be a non-negative ${integer?'integer in paisa':'number'}`);
  if(!integer&&n.decimalPlaces()>3)throw new ApiError(400,`${label} supports up to 3 decimal places`);
  return n.toNumber();
}
export function normalizeSales(body){
  try{
    if(body.moneyUnit!=='PAISA')throw new ApiError(409,'Refresh the application: daily-sales amounts and rates must be sent in paisa');
    let rows=body.entries;
    if(Array.isArray(body.categories)){
      rows=[];
      for(const category of body.categories){
        if(Array.isArray(category.rows)){for(const row of category.rows)rows.push({...row,category:category.category});continue}
        // Older category clients are still accepted; monetary values must be paisa.
        if(Number(category.cashAmount)>0)rows.push({category:category.category,channel:'CASH',amount:category.cashAmount});
        if(Number(category.billToCompanyAmount)>0||category.couponRate!=null)rows.push({category:category.category,channel:'BILL_TO_COMPANY',amount:category.billToCompanyAmount,rate:category.couponRate,quantity:category.couponQuantity});
      }
    }
    if(!Array.isArray(rows)||!rows.length||rows.length>500)throw new ApiError(400,'Enter between 1 and 500 sales rows');
    const result=rows.map((row,index)=>{
      const label=`Row ${index+1}`,category=String(row.category||'').trim();
      const channel=row.paymentMode==='BTC'?'BILL_TO_COMPANY':row.paymentMode||row.channel;
      if(!category||category.length>80||!modes.has(channel))throw new ApiError(400,`${label}: invalid category or payment mode`);
      const rate=numeric(row.rate,`${label} rate`,{optional:true,integer:true});
      const quantity=numeric(row.quantity,`${label} quantity`,{optional:true});
      let amount=numeric(row.amount,`${label} amount`,{optional:true,integer:true});
      if((rate===null)!==(quantity===null))throw new ApiError(400,`${label}: enter both rate and quantity`);
      if(rate!==null){
        if(quantity<=0)throw new ApiError(400,`${label}: quantity must be greater than zero`);
        const computed=new Decimal(rate).times(quantity).toDecimalPlaces(0,Decimal.ROUND_HALF_UP).toNumber();
        if(computed>MAX_MONEY)throw new ApiError(400,`${label}: amount is too large`);
        if(amount!==null&&amount!==computed)throw new ApiError(400,`${label}: amount must equal rate × quantity, rounded to paisa`);
        amount=computed;
      }else if(row.paymentMode)throw new ApiError(400,`${label}: rate and quantity are required`);
      if(amount===null)throw new ApiError(400,`${label}: amount is required`);
      return {category,channel,rate,quantity,amount,notes:String(row.notes||'').trim().slice(0,300)||null};
    });
    if(result.reduce((sum,row)=>sum.plus(row.amount),new Decimal(0)).greaterThan(MAX_MONEY))throw new ApiError(400,'Daily sales total is too large');
    logs.info({rows:result.length},'Daily sales rows validated');
    return result;
  }catch(error){
    logs.error({message:error.message},'Daily sales validation failed');
    if(error instanceof ApiError)throw error;
    throw new ApiError(400,'Invalid daily sales number');
  }
}
export function salesTotals(entries){
  const totals={cash:0,billToCompany:0,stc:0,total:0};
  for(const row of entries){const amount=Number(row.amount||0);const key=row.channel==='CASH'?'cash':row.channel==='STC'?'stc':'billToCompany';totals[key]+=amount;totals.total+=amount}
  return totals;
}
