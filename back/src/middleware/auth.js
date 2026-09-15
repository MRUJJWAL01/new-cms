import { db } from '../config/db.js';
import { verifyAccessToken } from '../utils/tokens.js';
import { ApiError } from '../utils/apiError.js';

export async function requireAuth(req, res, next) {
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

export function requirePermissions(...permissions) {
  return (req, res, next) => {
    const allowed = permissions.every(
      (permission) =>
        req.user?.role === 'MASTER_ADMIN' || req.user?.permissions?.includes(permission)
    );
    if (!allowed) return next(new ApiError(403, 'Insufficient permissions'));
    return next();
  };
}
