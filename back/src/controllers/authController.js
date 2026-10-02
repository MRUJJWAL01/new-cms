import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { db } from '../config/db.js';
import { ApiError } from '../utils/apiError.js';
import {
  hashToken,
  randomTokenId,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken
} from '../utils/tokens.js';
import env from '../config/env.js';
import { sendPasswordResetEmail } from '../services/onboardingEmailService.js';
import logs from '../config/logger.js';

function durationToMs(value) {
  const match = String(value).trim().match(/^(\d+)(s|m|h|d)$/i);
  if (!match) throw new Error('JWT_REFRESH_EXPIRES must use a duration such as 30m, 12h, or 7d');
  const amount = Number(match[1]);
  const units = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };
  return amount * units[match[2].toLowerCase()];
}

const REFRESH_TOKEN_TTL_MS = durationToMs(env.jwtRefreshExpires);

function setRefreshCookie(res, token) {
  res.cookie('refreshToken', token, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    maxAge: REFRESH_TOKEN_TTL_MS,
    path: '/api/v1/auth'
  });
}

function clearRefreshCookie(res) {
  res.clearCookie('refreshToken', {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    path: '/api/v1/auth'
  });
}

function refreshTokenFromRequest(req) {
  const cookieToken = req.cookies?.refreshToken;
  if (cookieToken) return { token: cookieToken, source: 'cookie' };
  const bodyToken = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken.trim() : '';
  if (bodyToken) {
    logs.info({ source: 'body' }, 'Refresh token fallback received');
    return { token: bodyToken, source: 'body' };
  }
  logs.error({ hasCookie: false, hasBodyToken: false }, 'Refresh token missing from request');
  return { token: '', source: 'missing' };
}

function publicUser(user) {
  if (!user) return null;
  const { passwordHash, refreshTokens, ...safeUser } = user;
  return { ...safeUser, _id: safeUser.id };
}

async function issueTokenPair(user, tx = db) {
  const tokenId = randomTokenId();
  const refreshToken = signRefreshToken(user, tokenId);

  await tx.refreshToken.create({
    data: {
      userId: user.id,
      tokenId,
      tokenHash: hashToken(refreshToken),
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS)
    }
  });

  return { accessToken: signAccessToken(user), refreshToken };
}

export async function register(req, res) {
  const email = req.body.email.toLowerCase();
  const exists = await db.user.findUnique({ where: { email }, select: { id: true } });
  if (exists) throw new ApiError(409, 'Email already registered');

  const passwordHash = await bcrypt.hash(req.body.password, env.bcryptRounds);
  const user = await db.user.create({
    data: {
      name: req.body.name,
      email,
      mobile: req.body.mobile,
      passwordHash,
      role: 'MEMBER'
    }
  });

  const tokens = await issueTokenPair(user);
  setRefreshCookie(res, tokens.refreshToken);
  logs.info({ userId: user.id }, 'Registration token pair issued');
  res.status(201).json({
    success: true,
    message: 'Registration successful',
    data: { user: publicUser(user), accessToken: tokens.accessToken, refreshToken: tokens.refreshToken }
  });
}

export async function login(req, res) {
  const email = String(req.body.email).trim().toLowerCase();
  const user = await db.user.findUnique({ where: { email } });

  if (!user) {
    logs.error({ emailDomain: email.split('@')[1] || 'unknown', reason: 'user_not_found' }, 'Login rejected');
    throw new ApiError(401, 'Invalid email or password');
  }

  if (user.status !== 'ACTIVE') {
    logs.error({ userId: user.id, reason: 'user_inactive' }, 'Login rejected');
    throw new ApiError(401, 'Invalid email or password');
  }

  if (!(await bcrypt.compare(req.body.password, user.passwordHash))) {
    logs.error({ userId: user.id, reason: 'password_mismatch' }, 'Login rejected');
    throw new ApiError(401, 'Invalid email or password');
  }

  await db.refreshToken.deleteMany({
    where: {
      userId: user.id,
      OR: [{ expiresAt: { lte: new Date() } }, { revokedAt: { not: null } }]
    }
  });

  const tokens = await issueTokenPair(user);
  setRefreshCookie(res, tokens.refreshToken);
  logs.info({ userId: user.id }, 'Login token pair issued');
  res.json({
    success: true,
    message: user.mustChangePassword ? 'Password change required' : 'Login successful',
    data: { user: publicUser(user), accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, passwordChangeRequired: Boolean(user.mustChangePassword) }
  });
}

export async function refresh(req, res) {
  const { token, source } = refreshTokenFromRequest(req);
  if (!token) throw new ApiError(401, 'Refresh token missing');

  let payload;
  try {
    payload = verifyRefreshToken(token);
  } catch {
    throw new ApiError(401, 'Invalid or expired refresh token');
  }

  const user = await db.user.findUnique({ where: { id: payload.sub } });
  if (!user || user.status !== 'ACTIVE') throw new ApiError(401, 'User is not active');

  const stored = await db.refreshToken.findUnique({ where: { tokenId: payload.tokenId } });
  if (
    !stored ||
    stored.userId !== user.id ||
    stored.revokedAt ||
    stored.expiresAt <= new Date() ||
    stored.tokenHash !== hashToken(token)
  ) {
    throw new ApiError(401, 'Refresh token has been revoked');
  }

  const nextTokenId = randomTokenId();
  const nextRefreshToken = signRefreshToken(user, nextTokenId);

  await db.$transaction(async (tx) => {
    const revoked = await tx.refreshToken.updateMany({
      where: { id: stored.id, revokedAt: null },
      data: { revokedAt: new Date() }
    });
    if (revoked.count !== 1) throw new ApiError(401, 'Refresh token has been revoked');

    await tx.refreshToken.create({
      data: {
        userId: user.id,
        tokenId: nextTokenId,
        tokenHash: hashToken(nextRefreshToken),
        expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS)
      }
    });
  });

  setRefreshCookie(res, nextRefreshToken);
  logs.info({ userId: user.id, source }, 'Refresh token rotated');
  res.json({
    success: true,
    message: 'Token refreshed',
    data: { accessToken: signAccessToken(user), refreshToken: nextRefreshToken }
  });
}

export async function logout(req, res) {
  const { token, source } = refreshTokenFromRequest(req);
  if (token) {
    try {
      const payload = verifyRefreshToken(token);
      await db.refreshToken.updateMany({
        where: { userId: payload.sub, tokenId: payload.tokenId, revokedAt: null },
        data: { revokedAt: new Date() }
      });
      logs.info({ userId: payload.sub, source }, 'Refresh token revoked during logout');
    } catch {
      // Logout remains idempotent for missing/invalid/expired cookies.
      logs.error({ source }, 'Logout refresh token revoke skipped');
    }
  }

  clearRefreshCookie(res);
  res.json({ success: true, message: 'Logged out successfully' });
}

export async function me(req, res) {
  const assignments=await db.userCanteen.findMany({where:{userId:req.user.id},include:{canteen:{select:{id:true,name:true,code:true,siteName:true,location:true,status:true}}}});
  const canteens=assignments.map(a=>a.canteen).filter(c=>c?.status==='ACTIVE');
  res.json({ success: true, data: { user: {...publicUser(req.user),canteens} } });
}

export async function changePassword(req,res){
  const user=await db.user.findUnique({where:{id:req.user.id}});
  if(!user||user.status!=='ACTIVE')throw new ApiError(401,'User is not active');
  if(!(await bcrypt.compare(req.body.currentPassword,user.passwordHash)))throw new ApiError(400,'Current password is incorrect');
  if(await bcrypt.compare(req.body.newPassword,user.passwordHash))throw new ApiError(400,'New password must be different from the temporary password');
  const passwordHash=await bcrypt.hash(req.body.newPassword,env.bcryptRounds);
  await db.$transaction(async tx=>{await tx.user.update({where:{id:user.id},data:{passwordHash,mustChangePassword:false,passwordChangedAt:new Date()}});await tx.refreshToken.deleteMany({where:{userId:user.id}})});
  clearRefreshCookie(res);res.json({success:true,message:'Password changed successfully. Please sign in again.'});
}


const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;
const FORGOT_PASSWORD_MESSAGE = 'If an active account exists for that email, a password reset link has been sent.';

export async function forgotPassword(req,res){
  const email=String(req.body.email).trim().toLowerCase();
  const user=await db.user.findUnique({where:{email}});
  // Always return the same response so this endpoint cannot be used to enumerate accounts.
  if(!user || user.status!=='ACTIVE'){return res.json({success:true,message:FORGOT_PASSWORD_MESSAGE});}
  const token=crypto.randomBytes(32).toString('base64url');
  const tokenHash=hashToken(token);
  await db.$transaction(async tx=>{
    await tx.passwordResetToken.deleteMany({where:{userId:user.id}});
    await tx.passwordResetToken.create({data:{userId:user.id,tokenHash,expiresAt:new Date(Date.now()+PASSWORD_RESET_TTL_MS),usedAt:null}});
  });
  try { await sendPasswordResetEmail({name:user.name,email:user.email,token}); } catch {
    // Keep the public response indistinguishable. Remove an undelivered token so it cannot be used accidentally.
    await db.passwordResetToken.deleteMany({where:{userId:user.id,tokenHash}});
  }
  res.json({success:true,message:FORGOT_PASSWORD_MESSAGE});
}

export async function resetPassword(req,res){
  const token=String(req.body.token||'');
  const tokenHash=hashToken(token);
  const now=new Date();
  const record=await db.passwordResetToken.findFirst({where:{tokenHash,usedAt:null,expiresAt:{gt:now}}});
  if(!record) throw new ApiError(400,'Password reset link is invalid or has expired');
  const user=await db.user.findUnique({where:{id:record.userId}});
  if(!user || user.status!=='ACTIVE') throw new ApiError(400,'Password reset link is invalid or has expired');
  if(await bcrypt.compare(req.body.newPassword,user.passwordHash)) throw new ApiError(400,'New password must be different from the current password');
  const passwordHash=await bcrypt.hash(req.body.newPassword,env.bcryptRounds);
  await db.$transaction(async tx=>{
    const consumed=await tx.passwordResetToken.updateMany({where:{id:record.id,usedAt:null,expiresAt:{gt:new Date()}},data:{usedAt:new Date()}});
    if(consumed.count!==1) throw new ApiError(400,'Password reset link is invalid or has expired');
    await tx.user.update({where:{id:user.id},data:{passwordHash,mustChangePassword:false,passwordChangedAt:new Date()}});
    await tx.refreshToken.deleteMany({where:{userId:user.id}});
    await tx.passwordResetToken.deleteMany({where:{userId:user.id}});
  });
  clearRefreshCookie(res);
  res.json({success:true,message:'Password reset successfully. Please sign in with your new password.'});
}
