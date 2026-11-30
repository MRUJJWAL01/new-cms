import logs from '../config/logger.js';
import crypto from 'node:crypto';
import { pool } from '../config/db.js';

const MUTATIONS=new Set(['POST','PUT','PATCH','DELETE']);
const CRITICAL=[
 /^\/api\/v1\/canteens(?:\/|$)/,
 /^\/api\/v1\/contracts(?:\/|$)/,
 /^\/api\/v1\/purchases(?:\/|$)/,
 /^\/api\/v1\/vendor-payments(?:\/|$)/,
 /^\/api\/v1\/ingredients\/(?:receive|adjust|wastage)(?:\/|$)/,
 /^\/api\/v1\/consumption(?:\/|$)/,
 /^\/api\/v1\/daily-sales(?:\/|$)/,
 /^\/api\/v1\/expenses(?:\/|$)/,
 /^\/api\/v1\/(?:managers|staff|suppliers)(?:\/|$)/,
 /^\/api\/v1\/auth\/(?:forgot-password|reset-password|change-password)(?:\/|$)/,
 /^\/api\/v1\/gas(?:\/|$)/
];
const canonical=v=>{if(Array.isArray(v))return v.map(canonical);if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));return v};
const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const isCritical=req=>MUTATIONS.has(req.method)&&CRITICAL.some(x=>x.test(req.path));

export async function idempotency(req,res,next){
 if(!isCritical(req))return next();
 if(req.path.startsWith('/api/v1/staff')){
  logs.info({method:req.method},'Staff idempotency check');
  res.on('finish',()=>{
   if(res.statusCode>=400)logs.error({status:res.statusCode},'Staff mutation failed');
  });
 }

 const key=String(req.get('Idempotency-Key')||'').trim();
 const scopeKey=String(req.get('x-canteen-id')||'global').trim().toLowerCase();
 // Backward compatibility for older clients: server-side business uniqueness still applies.
 if(!key)return next();
 if(key.length<16||key.length>128)return res.status(400).json({success:false,message:'Invalid request key'});
 const fingerprint=hash(JSON.stringify(canonical({method:req.method,path:req.path,query:req.query,body:req.body,canteen:req.get('x-canteen-id')||null})));
 const expiresAt=new Date(Date.now()+24*60*60*1000);
 let owner=false;
 try{
  const inserted=await pool.query(`INSERT INTO "IdempotencyRequest" ("scopeKey",key,"requestHash",status,"expiresAt") VALUES ($1,$2,$3,'PROCESSING',$4) ON CONFLICT ("scopeKey",key) DO NOTHING RETURNING key`,[scopeKey,key,fingerprint,expiresAt]);
  owner=inserted.rowCount===1;
  logs.info({method:req.method,path:req.path,scopeKey,owner},'Idempotency request checked');
  if(!owner){
   for(let i=0;i<40;i++){
    const {rows}=await pool.query(`SELECT "requestHash",status,"statusCode","responseBody","expiresAt" FROM "IdempotencyRequest" WHERE "scopeKey"=$1 AND key=$2`,[scopeKey,key]);const row=rows[0];
    if(!row){owner=true;break}
    if(row.requestHash!==fingerprint)return res.status(409).json({success:false,message:'This request key was already used for a different operation'});
    if(row.status==='COMPLETED')return res.status(row.statusCode||200).json(row.responseBody);
    if(row.status==='FAILED')return res.status(row.statusCode||400).json(row.responseBody);
    if(new Date(row.expiresAt)<=new Date()){const reclaimed=await pool.query(`UPDATE "IdempotencyRequest" SET "requestHash"=$3,status='PROCESSING',"statusCode"=NULL,"responseBody"=NULL,"expiresAt"=$4,"updatedAt"=now() WHERE "scopeKey"=$1 AND key=$2 AND "expiresAt"<=now() RETURNING key`,[scopeKey,key,fingerprint,expiresAt]);if(reclaimed.rowCount){owner=true;break}}
    await sleep(100);
   }
   if(!owner)return res.status(409).json({success:false,message:'This operation is already being processed. Please wait.'});
  }
 }catch(e){logs.error({method:req.method,path:req.path,scopeKey,code:e.code},'Idempotency check failed');if(e.code==='42P01'||e.code==='42703')return next();return next(e)}
 const originalJson=res.json.bind(res);
 // Finalize the durable idempotency record BEFORE releasing the HTTP response.
 // This closes the common "DB commit succeeded but response was lost" retry window:
 // once the client can observe success, a retry is guaranteed to find COMPLETED.
 // If the connection disappears while finalizing, the request remains PROCESSING and
 // a retry waits/replays instead of executing the business mutation a second time.
 let responseFinalized=false;
 res.json=body=>{
  if(responseFinalized||res.headersSent)return res;
  responseFinalized=true;
  const statusCode=res.statusCode||200;
  const finalize=statusCode>=500
   ? pool.query(`DELETE FROM "IdempotencyRequest" WHERE "scopeKey"=$1 AND key=$2`,[scopeKey,key])
   : pool.query(`UPDATE "IdempotencyRequest" SET status=$3,"statusCode"=$4,"responseBody"=$5::jsonb,"updatedAt"=now() WHERE "scopeKey"=$1 AND key=$2`,[scopeKey,key,statusCode>=400?'FAILED':'COMPLETED',statusCode,JSON.stringify(body)]);
  finalize.then(()=>originalJson(body)).then(()=>logs.info({method:req.method,path:req.path,scopeKey,statusCode},'Idempotency response finalized')).catch(err=>{logs.error({method:req.method,path:req.path,scopeKey,code:err.code},'Idempotency response finalization failed');next(err)});
  return res;
 };
 next();
}
