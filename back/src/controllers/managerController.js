import logs from '../config/logger.js';
import {requestedCanteens,replaceManagerAssignments,lockManagerAssignments} from '../services/managerAssignmentService.js';
import bcrypt from 'bcryptjs';import crypto from 'node:crypto';import {db} from '../config/db.js';import env from '../config/env.js';import {ApiError} from '../utils/apiError.js';import {sendUserOnboarding} from '../services/onboardingEmailService.js';
const includeAssignment={assignments:{include:{canteen:{select:{id:true,name:true,code:true,status:true}}}}};
const output=u=>{const {passwordHash,...x}=u;const a=x.assignments?.[0];return {...x,_id:x.id,canteen:a?.canteen||null,canteens:(x.assignments||[]).map(a=>a.canteen).filter(Boolean),canteenIds:(x.assignments||[]).map(a=>a.canteenId),assignments:undefined}};
const temporaryPassword=()=>`Kf!${crypto.randomBytes(8).toString('base64url')}9a`;
async function deliver(user,password){try{await sendUserOnboarding({name:user.name,email:user.email,password});await db.user.update({where:{id:user.id},data:{onboardingSentAt:new Date()}});return {sent:true}}catch(e){logs.error({userId:user.id,message:e.message},'Manager onboarding delivery failed');return {sent:false,message:e.message}}}
export async function list(req,res){const rows=await db.user.findMany({where:{role:'CANTEEN_MANAGER'},orderBy:{createdAt:'desc'},include:includeAssignment});res.json({success:true,data:{managers:rows.map(output)}})}
export async function create(req,res){
 const ids=requestedCanteens(req.body,true),email=String(req.body.email).trim().toLowerCase();
 if(await db.user.findUnique({where:{email}}))throw new ApiError(409,'Email already registered');
 const password=req.body.password||temporaryPassword(),passwordHash=await bcrypt.hash(password,env.bcryptRounds);
 const row=await db.$transaction(async tx=>{
  await lockManagerAssignments(tx);
  const u=await tx.user.create({data:{name:req.body.name,email,mobile:req.body.mobile||null,passwordHash,role:'CANTEEN_MANAGER',permissions:[],status:req.body.status||'ACTIVE',mustChangePassword:true,passwordChangedAt:null}});
  if(ids.length)await replaceManagerAssignments(tx,u,ids);
  return tx.user.findUnique({where:{id:u.id},include:includeAssignment});
 });
 logs.info({userId:row.id,count:ids.length},'Manager account created');
 const delivery=await deliver(row,password);
 res.status(201).json({success:true,message:delivery.sent?'Canteen Manager created and onboarding email sent':'Canteen Manager created; onboarding email is pending',data:{manager:output(row),onboardingEmail:delivery}});
}
export async function update(req,res){
 const ids=requestedCanteens(req.body);
 const row=await db.$transaction(async tx=>{
  await lockManagerAssignments(tx);
  const existing=await tx.user.findFirst({where:{id:req.params.id,role:'CANTEEN_MANAGER'}});
  if(!existing)throw new ApiError(404,'Canteen Manager not found');
  const data={};for(const k of ['name','mobile','status'])if(req.body[k]!==undefined)data[k]=req.body[k];
  const user=await tx.user.update({where:{id:existing.id},data});
  if(ids)await replaceManagerAssignments(tx,user,ids);
  else if(data.name!==undefined||data.mobile!==undefined)await tx.canteen.updateMany({where:{managerUserId:user.id},data:{contactPerson:user.name,phone:user.mobile||null}});
  if(data.status&&data.status!=='ACTIVE')await tx.refreshToken.deleteMany({where:{userId:user.id}});
  return tx.user.findUnique({where:{id:user.id},include:includeAssignment});
 });
 logs.info({userId:row.id,count:row.assignments.length},'Manager configuration saved');res.json({success:true,message:'Canteen Manager updated',data:{manager:output(row)}});
}
export async function resetPassword(req,res){const u=await db.user.findFirst({where:{id:req.params.id,role:'CANTEEN_MANAGER'},include:includeAssignment});if(!u)throw new ApiError(404,'Canteen Manager not found');const password=req.body.password||temporaryPassword();const passwordHash=await bcrypt.hash(password,env.bcryptRounds);await db.$transaction(async tx=>{await tx.user.update({where:{id:u.id},data:{passwordHash,mustChangePassword:true,passwordChangedAt:null}});await tx.refreshToken.deleteMany({where:{userId:u.id}})});const delivery=await deliver(u,password);res.json({success:true,message:delivery.sent?'Manager access reset and onboarding email sent':'Manager access reset; onboarding email could not be sent',data:{onboardingEmail:delivery}})}
export async function resendOnboarding(req,res){const u=await db.user.findFirst({where:{id:req.params.id,role:'CANTEEN_MANAGER'},include:includeAssignment});if(!u)throw new ApiError(404,'Canteen Manager not found');if(u.status!=='ACTIVE')throw new ApiError(409,'Reactivate the manager before resending onboarding');const password=temporaryPassword();const passwordHash=await bcrypt.hash(password,env.bcryptRounds);await db.$transaction(async tx=>{await tx.user.update({where:{id:u.id},data:{passwordHash,mustChangePassword:true,passwordChangedAt:null}});await tx.refreshToken.deleteMany({where:{userId:u.id}})});const delivery=await deliver(u,password);if(!delivery.sent)throw new ApiError(503,delivery.message);res.json({success:true,message:'Onboarding email resent; previous sessions and temporary password revoked'})}
