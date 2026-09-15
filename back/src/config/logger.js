import pino from 'pino';
import env from './env.js';

// Central logging policy: secrets must never be emitted, even if a future
// controller logs a request/config object explicitly.
const SENSITIVE_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.body.password',
  'req.body.passwordHash',
  'req.body.accessToken',
  'req.body.refreshToken',
  'req.body.token',
  'req.query.accessToken',
  'req.query.refreshToken',
  'req.query.token',
  'password',
  'passwordHash',
  'accessToken',
  'refreshToken',
  'token',
  'DATABASE_URL',
  'databaseUrl',
  '*.password',
  '*.passwordHash',
  '*.accessToken',
  '*.refreshToken',
  '*.token',
  '*.DATABASE_URL',
  '*.databaseUrl'
];

const logger = pino({
  level: env.logLevel,
  redact: {
    paths: SENSITIVE_PATHS,
    censor: '[REDACTED]'
  }
});

export default logger;
