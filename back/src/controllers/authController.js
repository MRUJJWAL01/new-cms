import bcrypt from 'bcryptjs';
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
  res.status(201).json({
    success: true,
    message: 'Registration successful',
    data: { user: publicUser(user), accessToken: tokens.accessToken }
  });
}

export async function login(req, res) {
  const email = req.body.email.toLowerCase();
  const user = await db.user.findUnique({ where: { email } });

  if (!user || user.status !== 'ACTIVE' || !(await bcrypt.compare(req.body.password, user.passwordHash))) {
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
  res.json({
    success: true,
    message: 'Login successful',
    data: { user: publicUser(user), accessToken: tokens.accessToken }
  });
}

export async function refresh(req, res) {
  const token = req.cookies?.refreshToken;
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
  res.json({
    success: true,
    message: 'Token refreshed',
    data: { accessToken: signAccessToken(user) }
  });
}

export async function logout(req, res) {
  const token = req.cookies?.refreshToken;
  if (token) {
    try {
      const payload = verifyRefreshToken(token);
      await db.refreshToken.updateMany({
        where: { userId: payload.sub, tokenId: payload.tokenId, revokedAt: null },
        data: { revokedAt: new Date() }
      });
    } catch {
      // Logout remains idempotent for missing/invalid/expired cookies.
    }
  }

  clearRefreshCookie(res);
  res.json({ success: true, message: 'Logged out successfully' });
}

export async function me(req, res) {
  res.json({ success: true, data: { user: publicUser(req.user) } });
}
