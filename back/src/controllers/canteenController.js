import {lockManagerAssignments} from '../services/managerAssignmentService.js';
import logs from '../config/logger.js';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { db } from '../config/db.js';
import env from '../config/env.js';
import { ApiError } from '../utils/apiError.js';
import { legacy } from '../db/serialize.js';
import { sendUserOnboarding } from '../services/onboardingEmailService.js';

const userSelect={id:true,name:true,email:true,mobile:true,role:true,status:true};
const include={manager:{select:userSelect},assignments:{include:{user:{select:userSelect}}},staff:{select:{id:true,name:true,employeeId:true,status:true}}};
const clean=v=>String(v??'').trim()||null;
const temporaryPassword=()=>`Kf!${crypto.randomBytes(8).toString('base64url')}9a`;

async function nextCode(tx){
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('krishna-facility-canteen-code'))`;
  const rows=await tx.$queryRaw`SELECT COALESCE(MAX((substring(code from '^CAN-([0-9]+)$'))::int),0)+1 AS n FROM "Canteen" WHERE code ~ '^CAN-[0-9]+$'`;
  return `CAN-${String(Number(rows[0]?.n||1)).padStart(6,'0')}`;
}

const dataFrom=body=>({
  name:String(body.name||'').trim(),
  companyName:clean(body.companyName)||'Krishna Facility',
  siteName:clean(body.siteName)||clean(body.location),
  location:clean(body.siteName)||clean(body.location),
  address:clean(body.address),city:clean(body.city),state:clean(body.state),pincode:clean(body.pincode),
  contactPerson:clean(body.managerName)||clean(body.contactPerson),phone:clean(body.managerMobile)||clean(body.phone),email:clean(body.managerEmail)||clean(body.email),
  status:body.status||'ACTIVE'
});

async function ensureManager(userId,store=db){if(!userId)return null;const u=await store.user.findUnique({where:{id:userId}});if(!u||u.status!=='ACTIVE'||u.role!=='CANTEEN_MANAGER')throw new ApiError(400,'Canteen manager must be an active Canteen Manager');return u;}
async function syncManagerAssignment(tx,canteen,managerUserId){
  if(!managerUserId)return;logs.info({canteenId:canteen.id,managerUserId},'Assigning canteen manager');
  const exists=await tx.userCanteen.findFirst({where:{userId:managerUserId,canteenId:canteen.id}});
  if(!exists)
  await tx.userCanteen.create({data:{userId:managerUserId,canteenId:canteen.id}});
  await tx.canteen.update({where:{id:canteen.id},data:{managerUserId}});
}
async function deliverManager(user,password){
  if(!user||!password)return {sent:false,skipped:true};
  try{await sendUserOnboarding({name:user.name,email:user.email,password});await db.user.update({where:{id:user.id},data:{onboardingSentAt:new Date()}});return {sent:true};}
  catch(error){logs.error({message:error.message},'Manager email failed');return {sent:false,message:error.message};}
}

export async function list(req,res){const where=['MASTER_ADMIN','ADMIN'].includes(req.user.role)?{}:{assignments:{userId:req.user.id}};const rows=await db.canteen.findMany({where,orderBy:{name:'asc'},include});res.json({success:true,data:{canteens:rows.map(legacy)}})}
export async function getOne(req,res){const where=['MASTER_ADMIN','ADMIN'].includes(req.user.role)?{id:req.params.id}:{id:req.params.id,assignments:{userId:req.user.id}};const row=await db.canteen.findFirst({where,include});if(!row)throw new ApiError(404,'Canteen not found');res.json({success:true,data:{canteen:legacy(row)}})}

export async function create(req,res){
  let onboarding=null;
  try{
    const existingManager=await ensureManager(req.body.managerUserId);
    const managerEmail=clean(req.body.managerEmail)?.toLowerCase()||null;
    if(existingManager&&managerEmail)throw new ApiError(400,'Choose an existing manager or enter new manager details, not both');
    if(managerEmail&&await db.user.findUnique({where:{email:managerEmail}}))throw new ApiError(409,'Manager email is already registered');
    const tempPassword=managerEmail?(clean(req.body.managerPassword)||temporaryPassword()):null;
    const passwordHash=tempPassword?await bcrypt.hash(tempPassword,env.bcryptRounds):null;
    const result=await db.$transaction(async tx=>{await lockManagerAssignments(tx);
      const code=await nextCode(tx);
      const c=await tx.canteen.create({data:{...dataFrom(req.body),code}});
      let manager=existingManager?await ensureManager(existingManager.id,tx):null;
      if(managerEmail){
        if(!clean(req.body.managerName))throw new ApiError(400,'Manager name is required when manager email is provided');
        manager=await tx.user.create({data:{name:clean(req.body.managerName),email:managerEmail,mobile:clean(req.body.managerMobile),passwordHash,role:'CANTEEN_MANAGER',permissions:[],status:'ACTIVE',mustChangePassword:true,passwordChangedAt:null}});
      }
      if(manager)await syncManagerAssignment(tx,c,manager.id);
      const row=await tx.canteen.findUnique({where:{id:c.id},include});
      return {row,manager,tempPassword};
    });
    if(result.manager&&result.tempPassword)onboarding=await deliverManager(result.manager,result.tempPassword);
    res.status(201).json({success:true,message:onboarding?.sent?'Canteen created and manager onboarding email sent':onboarding?.message?'Canteen and manager created; onboarding email is pending':'Canteen created',data:{canteen:legacy(result.row),onboardingEmail:onboarding}});
  }catch(e){if(e.code==='P2002')throw new ApiError(409,'Canteen code or manager email already exists');throw e}
}

export async function update(req,res){
  const managerProvided=Object.prototype.hasOwnProperty.call(req.body,'managerUserId');
  const manager=await ensureManager(req.body.managerUserId);
  try{const row=await db.$transaction(async tx=>{await lockManagerAssignments(tx);if(manager)await ensureManager(manager.id,tx);const current=await tx.canteen.findUnique({where:{id:req.params.id}});if(!current)throw new ApiError(404,'Canteen not found');const c=await tx.canteen.update({where:{id:req.params.id},data:dataFrom(req.body)});if(managerProvided){if(current.managerUserId&&current.managerUserId!==manager?.id)await tx.userCanteen.deleteMany({where:{userId:current.managerUserId,canteenId:c.id}});if(manager)await syncManagerAssignment(tx,c,manager.id);else await tx.canteen.update({where:{id:c.id},data:{managerUserId:null,contactPerson:null,phone:null,email:null}});}return tx.canteen.findUnique({where:{id:c.id},include})});res.json({success:true,message:'Canteen updated',data:{canteen:legacy(row)}})}catch(e){if(e.code==='P2025')throw new ApiError(404,'Canteen not found');throw e}}

export async function assignUser(req,res){const user=await db.user.findUnique({where:{id:req.body.userId}});if(!user||user.status!=='ACTIVE')throw new ApiError(400,'Active user not found');const c=await db.canteen.findUnique({where:{id:req.params.id}});if(!c)throw new ApiError(404,'Canteen not found');if(user.role==='CANTEEN_MANAGER'){if(c.managerUserId&&c.managerUserId!==user.id)throw new ApiError(409,'This canteen already has a manager');await db.$transaction(async tx=>{const current=await tx.canteen.findUnique({where:{id:c.id}});if(current.managerUserId&&current.managerUserId!==user.id)throw new ApiError(409,'This canteen already has a manager');const exists=await tx.userCanteen.findFirst({where:{userId:user.id,canteenId:c.id}});if(!exists)await tx.userCanteen.create({data:{userId:user.id,canteenId:c.id}});await tx.canteen.update({where:{id:c.id},data:{managerUserId:user.id}})});}else{const exists=await db.userCanteen.findFirst({where:{userId:user.id,canteenId:c.id}});if(!exists)await db.userCanteen.create({data:{userId:user.id,canteenId:c.id}});}res.json({success:true,message:'User assigned to canteen'})}
export async function unassignUser(req,res){const c=await db.canteen.findUnique({where:{id:req.params.id}});if(!c)throw new ApiError(404,'Canteen not found');if(c.managerUserId===req.params.userId)throw new ApiError(409,'Change the canteen manager before removing this assignment');await db.userCanteen.deleteMany({where:{canteenId:req.params.id,userId:req.params.userId}});res.json({success:true,message:'User removed from canteen'})}
export async function eligibleUsers(req,res){const users=await db.user.findMany({where:{status:'ACTIVE',role:{in:['MASTER_ADMIN','ADMIN','CANTEEN_MANAGER']}},orderBy:{name:'asc'},select:userSelect});res.json({success:true,data:{users:users.map(legacy)}})}

export async function lookupPincode(req,res){
  const pincode=String(req.params.pincode||'').trim();if(!/^\d{6}$/.test(pincode))throw new ApiError(400,'Enter a valid 6-digit Indian pincode');
  try{const response=await fetch(`https://api.postalpincode.in/pincode/${pincode}`,{signal:AbortSignal.timeout(5000)});if(!response.ok)throw new Error(`Lookup failed with ${response.status}`);const payload=await response.json();const first=payload?.[0]?.PostOffice?.[0];if(!first)throw new ApiError(404,'Pincode not found');res.json({success:true,data:{pincode,city:first.District||first.Name||'',state:first.State||'',district:first.District||'',postOffice:first.Name||''}})}
  catch(error){if(error instanceof ApiError)throw error;throw new ApiError(503,'Pincode lookup is temporarily unavailable; city/state can be entered manually');}
}
