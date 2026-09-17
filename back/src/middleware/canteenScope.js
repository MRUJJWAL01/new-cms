import { db } from '../config/db.js';
import { ApiError } from '../utils/apiError.js';
import { runWithCanteenScope } from '../db/canteenScope.js';

const ADMIN_ROLES = new Set(['MASTER_ADMIN','ADMIN']);
export async function requireCanteenScope(req,res,next){
  try{
    const requested=String(req.get('x-canteen-id')||req.query.canteenId||'').trim();
    const allReports=req.path.startsWith('/operational') && req.baseUrl==='/api/v1/reports' && String(req.query.scope||'').toLowerCase()==='all' && ADMIN_ROLES.has(req.user.role);
    if(allReports){req.reportAllCanteens=true;req.canteenId=null;req.canteen=null;return next();}
    const assignments=await db.userCanteen.findMany({where:{userId:req.user.id},include:{canteen:{select:{id:true,name:true,code:true,status:true}}}});
    const active=assignments.filter(a=>a.canteen?.status==='ACTIVE');
    if(req.user.role==='CANTEEN_MANAGER' && active.length!==1)throw new ApiError(403,'Canteen Manager must be assigned to exactly one active canteen');
    if(req.user.role==='CANTEEN_MANAGER' && requested && requested!==active[0].canteenId)throw new ApiError(403,'Canteen Manager cannot switch canteens');
    let canteenId=requested;
    if(!canteenId && !ADMIN_ROLES.has(req.user.role) && active.length===1)canteenId=active[0].canteenId;
    if(!canteenId)throw new ApiError(400,'Select a canteen before accessing operational data');
    const canteen=await db.canteen.findUnique({where:{id:canteenId},select:{id:true,name:true,code:true,status:true}});
    if(!canteen||canteen.status!=='ACTIVE')throw new ApiError(404,'Active canteen not found');
    if(!ADMIN_ROLES.has(req.user.role) && !active.some(a=>a.canteenId===canteenId))throw new ApiError(403,'You do not have access to this canteen');
    req.canteenId=canteenId; req.canteen=canteen;
    runWithCanteenScope(canteenId,next);
  }catch(e){next(e)}
}
