import bcrypt from 'bcryptjs';
import {db} from '../config/db.js';
import env from '../config/env.js';import {ApiError} from '../utils/apiError.js';import {legacy} from '../db/serialize.js';const select={id:true,name:true,email:true,mobile:true,role:true,permissions:true,department:true,profileImage:true,status:true,createdAt:true,updatedAt:true};

export async function create(req,res){
  const email=String(req.body.email||'').trim().toLowerCase();
  const exists=await db.user.findUnique({where:{email},select:{id:true}});
  if(exists)throw new ApiError(409,'Email already registered');
  const role=req.body.role||'MEMBER';
  if(req.user.role==='ADMIN'&&['MASTER_ADMIN','ADMIN'].includes(role))throw new ApiError(403,'Admin cannot assign an elevated role');
  const passwordHash=await bcrypt.hash(req.body.password,env.bcryptRounds);
  try{
    const x=await db.user.create({data:{name:req.body.name,email,mobile:req.body.mobile||null,passwordHash,role,permissions:req.body.permissions||[],department:req.body.department||null,profileImage:req.body.profileImage||null,status:req.body.status||'ACTIVE'},select});
    res.status(201).json({success:true,message:'Member created',data:{member:legacy(x)}});
  }catch(e){if(e.code==='P2002')throw new ApiError(409,'Email already registered');throw e}
}

export async function list(req,res){const q=String(req.query.q||'').trim();const where={...(q&&{OR:['name','email','mobile'].map(k=>({[k]:{contains:q,mode:'insensitive'}}))}),...(req.query.role&&{role:req.query.role}),...(req.query.status&&{status:req.query.status})};res.json({success:true,data:{members:(await db.user.findMany({where,select,orderBy:{createdAt:'desc'}})).map(legacy)}})}
export async function getOne(req,res){const x=await db.user.findUnique({where:{id:req.params.id},select});if(!x)throw new ApiError(404,'Member not found');res.json({success:true,data:{member:legacy(x)}})}
export async function update(req,res){const allowed=['name','mobile','role','permissions','department','profileImage','status'];const data=Object.fromEntries(Object.entries(req.body).filter(([k])=>allowed.includes(k)));if(req.user.role==='ADMIN'&&data.role&&['MASTER_ADMIN','ADMIN'].includes(data.role))throw new ApiError(403,'Admin cannot assign an elevated role');if(req.params.id===req.user.id&&data.status&&data.status!=='ACTIVE')throw new ApiError(400,'You cannot deactivate your own account');try{const x=await db.user.update({where:{id:req.params.id},data,select});res.json({success:true,message:'Member updated',data:{member:legacy(x)}})}catch(e){if(e.code==='P2025')throw new ApiError(404,'Member not found');throw e}}
export async function remove(req,res){if(req.params.id===req.user.id)throw new ApiError(400,'You cannot delete your own account');const refs=await db.order.count({where:{memberId:req.params.id}});if(refs){await db.user.update({where:{id:req.params.id},data:{status:'INACTIVE'}});return res.json({success:true,message:'Member deactivated because historical orders reference it'})}try{await db.user.delete({where:{id:req.params.id}})}catch{throw new ApiError(404,'Member not found')}res.json({success:true,message:'Member deleted'})}
