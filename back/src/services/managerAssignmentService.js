import {ApiError} from '../utils/apiError.js';
import logs from '../config/logger.js';
export async function lockManagerAssignments(tx){
 await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('manager-canteen-assignments'))`;
}
export function requestedCanteens(body,allowEmpty=false){
 if(body.canteenIds!==undefined&&body.canteenId!==undefined)throw new ApiError(400,'Send canteenIds or canteenId, not both');
 const ids=body.canteenIds??(body.canteenId?[body.canteenId]:undefined);
 if(ids===undefined)return allowEmpty?[]:undefined;
 if(!Array.isArray(ids)||(!allowEmpty&&!ids.length)||ids.length>100||ids.some(id=>typeof id!=='string'||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))||new Set(ids).size!==ids.length)throw new ApiError(400,'Select 1 to 100 distinct valid canteens');
 return ids;
}
export async function replaceManagerAssignments(tx,user,ids){
 try{
  await lockManagerAssignments(tx);
  const canteens=await tx.canteen.findMany({where:{id:{in:ids}}});
  if(canteens.length!==ids.length||canteens.some(c=>c.status!=='ACTIVE'))throw new ApiError(400,'All selected canteens must be active');
  if(canteens.some(c=>c.managerUserId&&c.managerUserId!==user.id))throw new ApiError(409,'A selected canteen already has another manager');
  const previous=await tx.canteen.findMany({where:{managerUserId:user.id}});
  for(const c of previous)if(!ids.includes(c.id))await tx.canteen.update({where:{id:c.id},data:{managerUserId:null,contactPerson:null,phone:null,email:null}});
  await tx.userCanteen.deleteMany({where:{userId:user.id}});
  for(const canteenId of ids){
   await tx.userCanteen.create({data:{userId:user.id,canteenId}});
   await tx.canteen.update({where:{id:canteenId},data:{managerUserId:user.id,contactPerson:user.name,phone:user.mobile||null,email:user.email}});
  }
  logs.info({userId:user.id,count:ids.length},'Manager assignments updated');
  return canteens;
 }catch(error){logs.error({userId:user.id,message:error.message},'Manager assignment failed');throw error}
}
