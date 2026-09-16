import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';

import hpp from 'hpp';
import compression from 'compression';
import env from '../config/env.js';
import logs from '../config/logger.js';

const allowedOrigins = new Set([
  'https://cmfrontend-lemon.vercel.app',
  'https://krishnafacility.in',
  'https://www.krishnafacility.in',
  ...env.corsOrigin.split(',').map((value) => value.trim().replace(/\/$/, '')).filter(Boolean)
]);
logs.info({ originCount: allowedOrigins.size }, 'CORS allowlist configured');

export const securityMiddleware = [
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' }
  }),
  cors({
    origin(origin, callback) {
      const allowed = !origin || allowedOrigins.has(origin);
      if (!allowed) logs.error('Request origin is not in the CORS allowlist');
      callback(null, allowed);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']
  }),
  
  hpp(),
  compression()
];

export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests, try again later' }
});

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, message: 'Too many authentication attempts, try again later' }
});
