import { db } from '../config/db.js';
import { verifyAccessToken } from '../utils/tokens.js';
import { ApiError } from '../utils/apiError.js';
import logs from '../config/logger.js';
import {DEFAULT_ROLE_PERMISSION_KEYS} from '../common/constants/access-control.constants.js';

async function authenticate(req, res, next, allowPasswordChange = false) {
  const header = req.get('authorization');
  if (!header?.startsWith('Bearer ')) {
    return next(new ApiError(401, 'Authentication required'));
  }

  try {
    const payload = verifyAccessToken(header.slice(7));
    if (payload.type !== 'access') return next(new ApiError(401, 'Invalid or expired access token'));

    const user = await db.user.findUnique({ where: { id: payload.sub } });
    if (!user || user.status !== 'ACTIVE') {
      return next(new ApiError(401, 'User is not active'));
    }

    const { passwordHash, ...safeUser } = user;
    req.user = { ...safeUser, _id: safeUser.id };
    if (user.mustChangePassword && !allowPasswordChange) return next(new ApiError(403, 'PASSWORD_CHANGE_REQUIRED'));
    return next();
  } catch {
    return next(new ApiError(401, 'Invalid or expired access token'));
  }
}

export function requireRoles(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return next(new ApiError(403, 'Insufficient role permissions'));
    }
    return next();
  };
}

export function requirePermission(permission) {
  return (req,res,next) => {
    const explicit=Array.isArray(req.user?.permissions)?req.user.permissions:[];
    const defaults=DEFAULT_ROLE_PERMISSION_KEYS[req.user?.role]||[];
    const allowed=explicit.includes('*')||explicit.includes(permission)||defaults.includes('*')||defaults.includes(permission);
    if(!allowed){logs.error({userId:req.user?.id,permission},'Permission denied');return next(new ApiError(403,'Insufficient permission'))}
    logs.info({userId:req.user.id,permission},'Permission granted');
    return next();
  };
}


export function requireAuth(req,res,next){return authenticate(req,res,next,false)}
export function requireAuthForPasswordChange(req,res,next){return authenticate(req,res,next,true)}
