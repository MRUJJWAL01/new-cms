import {db} from '../config/db.js';
import {ApiError} from '../utils/apiError.js';
import {legacy} from '../db/serialize.js';

const inc={
  order:{select:{id:true,orderNo:true,status:true}},
  member:{select:{id:true,name:true,email:true,mobile:true}},
  approvedBy:{select:{id:true,name:true,email:true}},
  items:{include:{food:{select:{id:true,name:true}}}}
};
const out=x=>legacy(x,{order:'order',member:'member',approvedBy:'approvedBy',items:'items'});
function where(req){
  const w={order:{canteenId:req.canteenId},...(req.user.role==='MEMBER'&&{memberId:req.user.id}),...(req.query.status&&{status:req.query.status}),...(req.query.approvalStatus&&{approvalStatus:req.query.approvalStatus}),...(req.query.q&&{invoiceNo:{contains:String(req.query.q),mode:'insensitive'}})};
  if(req.query.from||req.query.to)w.createdAt={...(req.query.from&&{gte:new Date(req.query.from)}),...(req.query.to&&{lte:new Date(`${req.query.to}T23:59:59.999Z`)})};
  return w;
}
export async function list(req,res){res.json({success:true,data:{invoices:(await db.invoice.findMany({where:where(req),include:inc,orderBy:{createdAt:'desc'},take:Math.min(Number(req.query.limit)||100,200)})).map(out)}})}
export async function getOne(req,res){const x=await db.invoice.findFirst({where:{id:req.params.id,order:{canteenId:req.canteenId},...(req.user.role==='MEMBER'&&{memberId:req.user.id})},include:inc});if(!x)throw new ApiError(404,'Invoice not found');res.json({success:true,data:{invoice:out(x)}})}
export async function byOrder(req,res){const x=await db.invoice.findFirst({where:{orderId:req.params.orderId,order:{canteenId:req.canteenId},...(req.user.role==='MEMBER'&&{memberId:req.user.id})},include:inc});if(!x)throw new ApiError(404,'Invoice not found');res.json({success:true,data:{invoice:out(x)}})}
export async function approve(req,res){
  const invoice=await db.$transaction(async tx=>{
    const current=await tx.invoice.findFirst({where:{id:req.params.id,order:{canteenId:req.canteenId}}});
    if(!current)throw new ApiError(404,'Invoice not found');
    if(current.status==='VOID')throw new ApiError(409,'Void invoice cannot be approved');
    if(current.approvalStatus==='APPROVED')return tx.invoice.findUnique({where:{id:current.id},include:inc});
    return tx.invoice.update({where:{id:current.id},data:{approvalStatus:'APPROVED',approvedAt:new Date(),approvedById:req.user.id,rejectedAt:null,rejectionReason:null},include:inc});
  });
  res.json({success:true,message:'Invoice approved',data:{invoice:out(invoice)}});
}
export async function reject(req,res){
  const invoice=await db.$transaction(async tx=>{
    const current=await tx.invoice.findFirst({where:{id:req.params.id,order:{canteenId:req.canteenId}}});
    if(!current)throw new ApiError(404,'Invoice not found');
    if(current.status==='VOID')throw new ApiError(409,'Void invoice cannot be rejected');
    if(current.approvalStatus==='APPROVED')throw new ApiError(409,'Approved invoice cannot be rejected');
    return tx.invoice.update({where:{id:current.id},data:{approvalStatus:'REJECTED',rejectedAt:new Date(),rejectionReason:req.body.reason,approvedAt:null,approvedById:null},include:inc});
  });
  res.json({success:true,message:'Invoice rejected',data:{invoice:out(invoice)}});
}
