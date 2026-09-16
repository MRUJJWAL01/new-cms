import { db } from '../config/db.js';
import { ApiError } from '../utils/apiError.js';

export async function requireCanteen(req,res,next){
  try{
    let requested=req.get('x-canteen-id')||req.query.canteenId||req.body?.canteenId||null;
    if(req.user.role==='STAFF'){
      if(!req.user.canteenId) throw new ApiError(403,'No canteen is assigned to this staff account');
      if(requested&&requested!==req.user.canteenId) throw new ApiError(403,'You can only access your assigned canteen');
      requested=req.user.canteenId;
    }
    if(!requested){
      const first=await db.canteen.findFirst({where:{status:'ACTIVE'},orderBy:{createdAt:'asc'}});
      if(!first) throw new ApiError(409,'No active canteen is configured');
      requested=first.id;
    }
    const canteen=await db.canteen.findFirst({where:{id:requested,status:'ACTIVE'}});
    if(!canteen) throw new ApiError(404,'Canteen not found or inactive');
    req.canteenId=canteen.id; req.canteen=canteen; next();
  }catch(e){next(e)}
}
