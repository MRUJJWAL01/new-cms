import 'dotenv/config';

const required = ['DATABASE_URL', 'JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'];
const missing = required.filter((key) => !process.env[key]?.trim());

if (missing.length) {
  throw new Error(`Configuration error: missing required environment variable${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}`);
}

const parseInteger = (key, fallback, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) => {
  const raw = process.env[key];
  const value = raw === undefined || raw === '' ? fallback : Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`Configuration error: ${key} must be an integer between ${min} and ${max}`);
  }
  return value;
};

const nodeEnv = process.env.NODE_ENV || 'development';
const cookieSameSite = (nodeEnv === 'production' ? 'none' : (process.env.COOKIE_SAME_SITE || 'lax')).toLowerCase();
if (!['lax', 'strict', 'none'].includes(cookieSameSite)) {
  throw new Error('Configuration error: COOKIE_SAME_SITE must be one of lax, strict, or none');
}

const databaseUrl = process.env.DATABASE_URL.trim();
if (!/^postgres(?:ql)?:\/\//i.test(databaseUrl)) {
  throw new Error('Configuration error: DATABASE_URL must be a PostgreSQL connection URL');
}

const env = {
  nodeEnv,
  port: parseInteger('PORT', 5000, { min: 1, max: 65535 }),
  databaseUrl,
  corsOrigin: process.env.CORS_ORIGIN || (nodeEnv === 'production' ? '' : 'http://localhost:5173'),
  jwtAccessSecret: process.env.JWT_ACCESS_SECRET.trim(),
  jwtRefreshSecret: process.env.JWT_REFRESH_SECRET.trim(),
  jwtAccessExpires: process.env.JWT_ACCESS_EXPIRES || '15m',
  jwtRefreshExpires: process.env.JWT_REFRESH_EXPIRES || '7d',
  cookieSecure: nodeEnv === 'production' ? true : process.env.COOKIE_SECURE === 'true',
  cookieSameSite,
  logLevel: process.env.LOG_LEVEL || 'info',
  bcryptRounds: parseInteger('BCRYPT_ROUNDS', 12, { min: 4, max: 31 })
};

if (env.nodeEnv === 'production' && env.cookieSameSite === 'none' && !env.cookieSecure) {
  throw new Error('Configuration error: COOKIE_SECURE=true is required when COOKIE_SAME_SITE=none');
}

export default env;
