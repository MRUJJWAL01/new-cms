import {db} from '../config/db.js';
import {legacy} from '../db/serialize.js';
import logs from '../config/logger.js';
import {normalizeSupplier} from '../utils/supplierValidation.js';
const include={assignments:{include:{canteen:{select:{id:true,name:true,status:true}}}}};
const output=row=>{const assignments=row.assignments||[];return {...legacy(row),assignments:undefined,canteenIds:assignments.map(a=>a.canteenId),canteens:assignments.map(a=>a.canteen).filter(Boolean)}};
export async function list(req,res){const q=String(req.query.q||'').trim();const where={...(q&&{OR:['name','company','phone'].map(k=>({[k]:{contains:q,mode:'insensitive'}}))}),...(req.query.status&&{status:req.query.status})};const rows=await db.supplier.findMany({where,include,orderBy:{createdAt:'desc'}});logs.info({count:rows.length},'Global suppliers listed');res.json({success:true,data:{suppliers:rows.map(output)}})}
export async function getOne(req,res){const row=await db.supplier.findUnique({where:{id:req.params.id},include});if(!row){const error=new Error('Supplier not found');error.statusCode=404;throw error}logs.info({supplierId:row.id},'Global supplier loaded');res.json({success:true,data:{supplier:output(row)}})}
async function save(req,res,editing){try{const row=await db.$transaction(async tx=>{
 await tx.$queryRawSql("SELECT pg_advisory_xact_lock(hashtext('supplier-assignments'))",[]);
 const existing=editing?await tx.supplier.findUnique({where:{id:req.params.id},include}):null;
 if(editing&&!existing){const error=new Error('Supplier not found');error.statusCode=404;throw error}
 const data=normalizeSupplier(req.body);
 if(req.body.canteenIds!==undefined)logs.info({supplierId:existing?.id,count:Array.isArray(req.body.canteenIds)?req.body.canteenIds.length:0},'Ignoring supplier canteen metadata; suppliers are global');
 const supplier=editing?await tx.supplier.update({where:{id:existing.id},data}):await tx.supplier.create({data:{...data,canteenId:null}});
 return tx.supplier.findUnique({where:{id:supplier.id},include});
 });logs.info({supplierId:row.id},'Supplier configuration saved');res.status(editing?200:201).json({success:true,message:editing?'Supplier updated':'Supplier created',data:{supplier:output(row)}})}catch(error){logs.error({code:error.code,status:error.statusCode},'Supplier save failed');throw error}}
export const create=(req,res)=>save(req,res,false);
export const update=(req,res)=>save(req,res,true);
export async function remove(req,res){try{await db.$transaction(async tx=>{
 await tx.$queryRawSql("SELECT pg_advisory_xact_lock(hashtext('supplier-assignments'))",[]);
 const row=await tx.supplier.findUnique({where:{id:req.params.id},include});if(!row){const error=new Error('Supplier not found');error.statusCode=404;throw error}
 // Retain historical purchase and stock references for every canteen.
 await tx.supplier.update({where:{id:row.id},data:{status:'INACTIVE'}});
 });logs.info({supplierId:req.params.id},'Supplier deactivated');res.json({success:true,message:'Supplier deactivated'})}catch(error){logs.error({code:error.code},'Supplier deactivation failed');throw error}}
