import { db } from '../config/db.js';
import { ApiError } from '../utils/apiError.js';
import { serialize } from '../db/serialize.js';

const include={entries:{orderBy:{createdAt:'asc'}}};
const CATEGORIES=['Breakfast','Lunch','Snacks','Dinner','Night','Extra Food'];
const COUPON_CATEGORIES=new Set(['Lunch','Extra Food']);
const cleanDate=value=>{const s=String(value||'');if(!/^\d{4}-\d{2}-\d{2}$/.test(s))throw new ApiError(400,'Sale date must be YYYY-MM-DD');return new Date(`${s}T00:00:00.000Z`)};
const num=(v,label,{nullable=false,scale=2}={})=>{if(nullable&&(v===''||v==null))return null;const n=Number(v);if(!Number.isFinite(n)||n<0)throw new ApiError(400,`${label} must be zero or greater`);return Number(n.toFixed(scale))};

// Part 8 accepts category-centric rows. Legacy channel rows remain accepted so Part 7 data/API clients are not broken.
const categoriesToEntries=rows=>{
 if(!Array.isArray(rows)||!rows.length)throw new ApiError(400,'At least one daily sales category is required');
 const seen=new Set(), out=[];
 for(const [i,x] of rows.entries()){
  const category=String(x.category||'').trim();
  if(!CATEGORIES.includes(category))throw new ApiError(400,`Invalid category at row ${i+1}`);
  if(seen.has(category))throw new ApiError(400,`Duplicate category: ${category}`); seen.add(category);
  const cash=num(x.cashAmount??0,`${category} employee/cash amount`);
  const bill=num(x.billToCompanyAmount??0,`${category} Bill-to-Company amount`);
  const couponRate=num(x.couponRate,`${category} coupon rate`,{nullable:true});
  const couponQuantity=num(x.couponQuantity,`${category} coupon quantity`,{nullable:true,scale:3});
  if(!COUPON_CATEGORIES.has(category)&&(couponRate!==null||couponQuantity!==null))throw new ApiError(400,`Coupon fields are not applicable to ${category}`);
  if((couponRate===null)!==(couponQuantity===null))throw new ApiError(400,`${category} coupon rate and quantity must be entered together`);
  const computed=couponRate!==null?Number((couponRate*couponQuantity).toFixed(2)):null;
  if(computed!==null&&Math.abs(computed-bill)>0.01)throw new ApiError(400,`${category} Bill-to-Company amount must equal coupon rate × coupon quantity`);
  if(cash>0)out.push({channel:'CASH',category,amount:cash,quantity:null,rate:null,notes:null});
  if(bill>0||computed!==null)out.push({channel:'BILL_TO_COMPANY',category,amount:computed??bill,quantity:couponQuantity,rate:couponRate,notes:null});
 }
 if(!out.length)throw new ApiError(400,'Enter at least one sales amount');
 return out;
};
const cleanLegacyEntries=entries=>{
 if(!Array.isArray(entries)||!entries.length)throw new ApiError(400,'At least one consolidated sales category is required');
 return entries.map((x,i)=>{const amount=num(x.amount,`Amount at row ${i+1}`),quantity=num(x.quantity,`Quantity at row ${i+1}`,{nullable:true,scale:3}),rate=num(x.rate,`Rate at row ${i+1}`,{nullable:true});if(!['CASH','BILL_TO_COMPANY'].includes(x.channel))throw new ApiError(400,`Invalid channel at row ${i+1}`);if(!String(x.category||'').trim())throw new ApiError(400,`Category is required at row ${i+1}`);return {channel:x.channel,category:String(x.category).trim().slice(0,80),amount,quantity,rate,notes:String(x.notes||'').trim().slice(0,300)||null}});
};
const cleanEntries=body=>Array.isArray(body.categories)?categoriesToEntries(body.categories):cleanLegacyEntries(body.entries);
const withTotals=sale=>{const x=serialize(sale);const entries=x.entries||[];const categoryMap=new Map(CATEGORIES.map(c=>[c,{category:c,cashAmount:0,billToCompanyAmount:0,couponRate:null,couponQuantity:null,total:0}]));for(const e of entries){if(!categoryMap.has(e.category))categoryMap.set(e.category,{category:e.category,cashAmount:0,billToCompanyAmount:0,couponRate:null,couponQuantity:null,total:0});const r=categoryMap.get(e.category),a=Number(e.amount||0);if(e.channel==='CASH')r.cashAmount+=a;else {r.billToCompanyAmount+=a;r.couponRate=e.rate==null?null:Number(e.rate);r.couponQuantity=e.quantity==null?null:Number(e.quantity)}r.total=r.cashAmount+r.billToCompanyAmount}const categories=[...categoryMap.values()];const cash=categories.reduce((n,e)=>n+e.cashAmount,0),billToCompany=categories.reduce((n,e)=>n+e.billToCompanyAmount,0);return {...x,categories,totals:{cash,billToCompany,total:cash+billToCompany}}};
export async function list(req,res){const where={};if(req.query.from)where.saleDate={...(where.saleDate||{}),gte:cleanDate(req.query.from)};if(req.query.to)where.saleDate={...(where.saleDate||{}),lte:cleanDate(req.query.to)};const sales=await db.dailySale.findMany({where,include,orderBy:{saleDate:'desc'}});res.json({success:true,data:{sales:sales.map(withTotals)}})}
export async function getOne(req,res){const sale=await db.dailySale.findUnique({where:{id:req.params.id},include});if(!sale)throw new ApiError(404,'Daily sale not found');res.json({success:true,data:{sale:withTotals(sale)}})}
export async function create(req,res){const saleDate=cleanDate(req.body.saleDate),entries=cleanEntries(req.body);const sale=await db.$transaction(async tx=>{const exists=await tx.dailySale.findFirst({where:{saleDate}});if(exists)throw new ApiError(409,'Daily consolidated sales already exist for this date');const head=await tx.dailySale.create({data:{saleDate,notes:String(req.body.notes||'').trim().slice(0,500)||null,createdById:req.user.id}});await tx.dailySaleEntry.createMany({data:entries.map(e=>({...e,dailySaleId:head.id}))});return tx.dailySale.findUnique({where:{id:head.id},include})});res.status(201).json({success:true,message:'Daily sales saved',data:{sale:withTotals(sale)}})}
export async function update(req,res){const entries=cleanEntries(req.body);const sale=await db.$transaction(async tx=>{const current=await tx.dailySale.findUnique({where:{id:req.params.id}});if(!current)throw new ApiError(404,'Daily sale not found');const saleDate=req.body.saleDate?cleanDate(req.body.saleDate):current.saleDate;if(req.body.saleDate){const duplicate=await tx.dailySale.findFirst({where:{saleDate,NOT:{id:current.id}}});if(duplicate)throw new ApiError(409,'Daily consolidated sales already exist for this date')}await tx.dailySale.update({where:{id:current.id},data:{saleDate,notes:String(req.body.notes||'').trim().slice(0,500)||null}});await tx.dailySaleEntry.deleteMany({where:{dailySaleId:current.id}});await tx.dailySaleEntry.createMany({data:entries.map(e=>({...e,dailySaleId:current.id}))});return tx.dailySale.findUnique({where:{id:current.id},include})});res.json({success:true,message:'Daily sales updated',data:{sale:withTotals(sale)}})}
