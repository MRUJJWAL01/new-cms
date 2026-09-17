import { db } from '../config/db.js';
import { ApiError } from '../utils/apiError.js';
import { legacy } from '../db/serialize.js';

const DAY=86400000;
const clean=v=>v===''||v===undefined?null:v;
const dateOnly=v=>v instanceof Date?v.toISOString().slice(0,10):String(v||'').slice(0,10);
const today=()=>new Date().toISOString().slice(0,10);
const daysBetween=(from,to)=>Math.ceil((Date.parse(`${to}T00:00:00Z`)-Date.parse(`${from}T00:00:00Z`))/DAY);
function decorate(row,base=today()){
  const x=legacy(row), end=dateOnly(x.endDate), start=dateOnly(x.startDate);
  const remaining=daysBetween(base,end);
  return {...x,startDate:start,endDate:end,daysRemaining:remaining,isCurrentlyActive:x.status==='ACTIVE'&&start<=base&&end>=base,isExpiringSoon:x.status==='ACTIVE'&&end>=base&&remaining<=30};
}
function payload(body){return {contractNumber:String(body.contractNumber).trim().toUpperCase(),title:String(body.title).trim(),startDate:body.startDate,endDate:body.endDate,status:body.status||'DRAFT',contractValue:clean(body.contractValue),billingType:clean(body.billingType),billingCycle:clean(body.billingCycle),notes:clean(body.notes)}}
function validateDates(body){if(body.endDate<body.startDate)throw new ApiError(400,'End Date cannot be before Start Date')}
export async function list(req,res){
  const soonDays=Math.min(Math.max(Number(req.query.soonDays)||30,1),365), base=today();
  const where={...(req.query.status&&{status:req.query.status}),...(req.query.q&&{OR:[{contractNumber:{contains:String(req.query.q),mode:'insensitive'}},{title:{contains:String(req.query.q),mode:'insensitive'}}]})};
  const rows=await db.contract.findMany({where,orderBy:[{endDate:'asc'},{createdAt:'desc'}]});
  const items=rows.map(r=>decorate(r,base));
  const active=items.filter(x=>x.isCurrentlyActive).sort((a,b)=>a.endDate.localeCompare(b.endDate));
  const expiringSoon=items.filter(x=>x.status==='ACTIVE'&&x.endDate>=base&&x.daysRemaining<=soonDays).sort((a,b)=>a.daysRemaining-b.daysRemaining);
  res.json({success:true,data:{contracts:items,summary:{activeContract:active[0]||null,activeCount:active.length,expiringSoon,expiringSoonCount:expiringSoon.length,soonDays}}});
}
export async function getOne(req,res){const row=await db.contract.findUnique({where:{id:req.params.id}});if(!row)throw new ApiError(404,'Contract not found');res.json({success:true,data:{contract:decorate(row)}})}
export async function create(req,res){validateDates(req.body);try{const row=await db.contract.create({data:payload(req.body)});res.status(201).json({success:true,message:'Contract created',data:{contract:decorate(row)}})}catch(e){if(e.code==='P2002')throw new ApiError(409,'Contract number already exists in this canteen');if(e.code==='P2006')throw new ApiError(400,'Invalid contract data');throw e}}
export async function update(req,res){validateDates(req.body);try{const row=await db.contract.update({where:{id:req.params.id},data:payload(req.body)});res.json({success:true,message:'Contract updated',data:{contract:decorate(row)}})}catch(e){if(e.code==='P2025')throw new ApiError(404,'Contract not found');if(e.code==='P2002')throw new ApiError(409,'Contract number already exists in this canteen');if(e.code==='P2006')throw new ApiError(400,'Invalid contract data');throw e}}
