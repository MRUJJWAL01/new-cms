const json = value => value == null ? null : JSON.stringify(value, (_k,v)=> typeof v === 'bigint' ? v.toString() : v);
export async function audit(tx,{canteenId,entityType,entityId,action,userId,reason=null,before=null,after=null}){
  await tx.$queryRaw`INSERT INTO "OperationalAuditLog" ("canteenId","entityType","entityId",action,reason,"beforeData","afterData","createdById") VALUES (${canteenId}::uuid,${entityType},${entityId}::uuid,${action},${reason||null},${json(before)}::jsonb,${json(after)}::jsonb,${userId}::uuid)`;
}
