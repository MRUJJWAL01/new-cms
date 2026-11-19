import { db } from '../config/db.js';
import { ApiError } from '../utils/apiError.js';
import { serialize } from '../db/serialize.js';
import {normalizeSales,salesTotals,SALES_CATEGORIES} from '../services/dailySalesService.js';
import logs from '../config/logger.js';

const include={entries:{orderBy:[{position:'asc'},{createdAt:'asc'},{id:'asc'}]}};
const cleanDate=value=>{const s=String(value||'');const date=new Date(s+'T00:00:00.000Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||Number.isNaN(date.getTime())||date.toISOString().slice(0,10)!==s)throw new ApiError(400,'Sale date must be a valid YYYY-MM-DD');return date};
const cleanEntries=async(body,options={})=>{
 const rows=Array.isArray(body.entries)?body.entries:[];
 const foodIds=[...new Set(rows.map(row=>String(row.foodId||row.food||'').trim()).filter(Boolean))];
 const foods=foodIds.length?await db.food.findMany({where:{id:{in:foodIds},status:'ACTIVE'},include:{category:{select:{id:true,name:true,status:true}}}}):[];
 const foodMap=new Map(foods.map(food=>[food.id,food]));
 logs.info({requestedFoodItems:foodIds.length,resolvedFoodItems:foods.length},'Resolving daily sales food menu items');
 return normalizeSales(body,foodMap,options).map((row,position)=>({...row,position}));
};
const withTotals=sale=>{
 const x=serialize(sale),entries=x.entries||[];
 const names=[...new Set([...SALES_CATEGORIES,...entries.map(e=>e.category)])];
 const categories=names.map(category=>{const rows=entries.filter(e=>e.category===category),t=salesTotals(rows),company=rows.filter(e=>e.channel==='BILL_TO_COMPANY');return {category,cashAmount:t.cash,upiAmount:t.upi,billToCompanyAmount:t.billToCompany,stcAmount:t.stc,otherAmount:t.other,couponRate:company.length===1?company[0].rate:null,couponQuantity:company.length===1?company[0].quantity:null,total:t.total,rows}});
 return {...x,categories,totals:salesTotals(entries),moneyUnit:'PAISA'};
};
async function listImpl(req,res){const where={};if(req.query.from)where.saleDate={...(where.saleDate||{}),gte:cleanDate(req.query.from)};if(req.query.to)where.saleDate={...(where.saleDate||{}),lte:cleanDate(req.query.to)};const sales=await db.dailySale.findMany({where,include,orderBy:{saleDate:'desc'}});res.json({success:true,data:{sales:sales.map(withTotals)}})}
async function getOneImpl(req,res){const sale=await db.dailySale.findUnique({where:{id:req.params.id},include});if(!sale)throw new ApiError(404,'Daily sale not found');res.json({success:true,data:{sale:withTotals(sale)}})}
async function createImpl(req,res){const saleDate=cleanDate(req.body.saleDate),entries=await cleanEntries(req.body);logs.info({rows:entries.length,manualFoodItems:entries.filter(entry=>entry.category==='Other'&&!entry.foodId).length},'Creating daily sales rows');const sale=await db.$transaction(async tx=>{const exists=await tx.dailySale.findFirst({where:{saleDate}});if(exists)throw new ApiError(409,'Daily consolidated sales already exist for this date');const head=await tx.dailySale.create({data:{saleDate,notes:String(req.body.notes||'').trim().slice(0,500)||null,createdById:req.user.id}});await tx.dailySaleEntry.createMany({data:entries.map(e=>({...e,dailySaleId:head.id}))});return tx.dailySale.findUnique({where:{id:head.id},include})});logs.info({id:sale.id},'Daily sales created');res.status(201).json({success:true,message:'Daily sales saved',data:{sale:withTotals(sale)}})}
async function updateImpl(req,res){const entries=await cleanEntries(req.body);const sale=await db.$transaction(async tx=>{const current=await tx.dailySale.findUnique({where:{id:req.params.id}});if(!current)throw new ApiError(404,'Daily sale not found');const saleDate=req.body.saleDate?cleanDate(req.body.saleDate):current.saleDate;if(req.body.saleDate){const duplicate=await tx.dailySale.findFirst({where:{saleDate,NOT:{id:current.id}}});if(duplicate)throw new ApiError(409,'Daily consolidated sales already exist for this date')}await tx.dailySale.update({where:{id:current.id},data:{saleDate,notes:String(req.body.notes||'').trim().slice(0,500)||null}});await tx.dailySaleEntry.deleteMany({where:{dailySaleId:current.id}});await tx.dailySaleEntry.createMany({data:entries.map(e=>({...e,dailySaleId:current.id}))});return tx.dailySale.findUnique({where:{id:current.id},include})});logs.info({id:sale.id},'Daily sales updated');res.json({success:true,message:'Daily sales updated',data:{sale:withTotals(sale)}})}

const logged=handler=>async(req,res)=>{try{return await handler(req,res)}catch(error){logs.error({code:error.code,message:error.message},'Daily sales request failed');if(error.code==='42703'&&/(position|foodId|itemName)/i.test(error.message))throw new ApiError(503,'Daily sales database update is pending. Apply the latest daily-sales migration before saving entries.');throw error}};
export const list=logged(listImpl);
export const getOne=logged(getOneImpl);
export const create=logged(createImpl);
export const update=logged(updateImpl);
