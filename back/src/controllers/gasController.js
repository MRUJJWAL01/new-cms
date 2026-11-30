import {db} from '../config/db.js';
import {ApiError} from '../utils/apiError.js';
import logs from '../config/logger.js';
const validDate=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''));
const num=v=>Number(v||0);
export async function list(req,res){
  const page=Number(req.query.page||1),pageSize=Number(req.query.pageSize||10);
  if(!Number.isInteger(page)||page<1||!Number.isInteger(pageSize)||![10,25,50].includes(pageSize)){logs.error({canteenId:req.canteenId,page:req.query.page,pageSize:req.query.pageSize},'Invalid gas movement pagination');throw new ApiError(400,'Page must be positive and pageSize must be 10, 25 or 50')}
  if((req.query.date&&!validDate(req.query.date))||(req.query.from&&!validDate(req.query.from))||(req.query.to&&!validDate(req.query.to))){logs.error({canteenId:req.canteenId,date:req.query.date,from:req.query.from,to:req.query.to},'Invalid gas movement date filter');throw new ApiError(400,'Date filters must use YYYY-MM-DD format')}
  const date=validDate(req.query.date)?req.query.date:null;
  const from=validDate(req.query.from)?req.query.from:null, to=validDate(req.query.to)?req.query.to:null;
  if(from&&to&&from>to){logs.error({canteenId:req.canteenId,from,to},'Invalid gas movement date range');throw new ApiError(400,'From date must be on or before To date')}
  const offset=(page-1)*pageSize;
  logs.info({canteenId:req.canteenId,page,pageSize,date,from,to},'Loading paginated gas movements');
  try{
    const [rows,countRows]=await Promise.all([
      db.$queryRaw`SELECT g.*,u.name AS "createdByName" FROM "GasMovement" g LEFT JOIN "User" u ON u.id=g."createdById" WHERE g."canteenId"=${req.canteenId}::uuid AND (${date}::date IS NULL OR g."movementDate"=${date}::date) AND (${from}::date IS NULL OR g."movementDate">=${from}::date) AND (${to}::date IS NULL OR g."movementDate"<=${to}::date) ORDER BY g."movementDate" DESC,g."createdAt" DESC LIMIT ${pageSize} OFFSET ${offset}`,
      db.$queryRaw`SELECT count(*)::int AS total FROM "GasMovement" g WHERE g."canteenId"=${req.canteenId}::uuid AND (${date}::date IS NULL OR g."movementDate"=${date}::date) AND (${from}::date IS NULL OR g."movementDate">=${from}::date) AND (${to}::date IS NULL OR g."movementDate"<=${to}::date)`
    ]);
    const total=num(countRows[0]?.total),totalPages=Math.max(1,Math.ceil(total/pageSize));
    logs.info({canteenId:req.canteenId,page,pageSize,total},'Paginated gas movements loaded');
    res.json({success:true,data:{movements:rows.map(x=>({...x,quantity:num(x.quantity),rate:num(x.rate),amount:num(x.amount)})),pagination:{page,pageSize,total,totalPages}}});
  }catch(error){
    logs.error({canteenId:req.canteenId,page,pageSize,code:error.code,message:error.message},'Loading paginated gas movements failed');
    throw error;
  }
}
export async function daily(req,res){
  const today=new Date().toISOString().slice(0,10),legacyDate=validDate(req.query.date)?req.query.date:null;
  if((req.query.date&&!legacyDate)||(req.query.from&&!validDate(req.query.from))||(req.query.to&&!validDate(req.query.to))){logs.error({canteenId:req.canteenId,date:req.query.date,from:req.query.from,to:req.query.to},'Invalid gas summary date filter');throw new ApiError(400,'Date filters must use YYYY-MM-DD format')}
  const from=legacyDate||(validDate(req.query.from)?req.query.from:today),to=legacyDate||(validDate(req.query.to)?req.query.to:from);
  if(from>to){logs.error({canteenId:req.canteenId,from,to},'Invalid gas summary date range');throw new ApiError(400,'From date must be on or before To date')}
  logs.info({canteenId:req.canteenId,from,to},'Loading gas summary for date range');
  try{
    const rows=await db.$queryRaw`SELECT COALESCE(sum(CASE WHEN "movementDate"<${from}::date AND direction='INWARD' THEN quantity WHEN "movementDate"<${from}::date AND direction='OUTWARD' THEN -quantity ELSE 0 END),0) opening,COALESCE(sum(CASE WHEN "movementDate">=${from}::date AND "movementDate"<=${to}::date AND direction='INWARD' THEN quantity ELSE 0 END),0) inward,COALESCE(sum(CASE WHEN "movementDate">=${from}::date AND "movementDate"<=${to}::date AND direction='OUTWARD' THEN quantity ELSE 0 END),0) outward,COALESCE(sum(CASE WHEN "movementDate"<=${to}::date AND direction='INWARD' THEN quantity WHEN "movementDate"<=${to}::date AND direction='OUTWARD' THEN -quantity ELSE 0 END),0) closing,COALESCE(sum(CASE WHEN "movementDate">=${from}::date AND "movementDate"<=${to}::date AND direction='INWARD' THEN amount ELSE 0 END),0) "inwardAmount" FROM "GasMovement" WHERE "canteenId"=${req.canteenId}::uuid`;
    const x=rows[0]||{};
    logs.info({canteenId:req.canteenId,from,to},'Gas summary for date range loaded');
    res.json({success:true,data:{date:to,from,to,opening:num(x.opening),inward:num(x.inward),outward:num(x.outward),closing:num(x.closing),inwardAmount:num(x.inwardAmount)}});
  }catch(error){
    logs.error({canteenId:req.canteenId,from,to,code:error.code,message:error.message},'Loading gas summary for date range failed');
    throw error;
  }
}
export async function create(req,res){
  const {date,direction,unit,reference,notes}=req.body, quantity=num(req.body.quantity),rate=num(req.body.rate);
  const amount=Math.round(quantity*rate*100)/100;
  if(direction==='OUTWARD'){
    const b=await db.$queryRaw`SELECT COALESCE(sum(CASE WHEN direction='INWARD' THEN quantity ELSE -quantity END),0) balance FROM "GasMovement" WHERE "canteenId"=${req.canteenId}::uuid AND "movementDate"<=${date}::date`;
    if(num(b[0]?.balance)<quantity)throw new ApiError(409,'Gas outward quantity exceeds available gas balance');
  }
  const rows=await db.$queryRaw`INSERT INTO "GasMovement" ("canteenId","movementDate",direction,quantity,unit,rate,amount,reference,notes,"createdById") VALUES (${req.canteenId}::uuid,${date}::date,${direction},${quantity}::decimal,${unit},${rate}::decimal,${amount}::decimal,${String(reference||'').trim()||null},${String(notes||'').trim()||null},${req.user.id}::uuid) RETURNING *`;
  res.status(201).json({success:true,message:'Gas movement recorded',data:{movement:{...rows[0],quantity,rate,amount}}});
}
