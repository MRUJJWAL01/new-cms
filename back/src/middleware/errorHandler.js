import { ApiError } from '../utils/apiError.js';
import logger from '../config/logger.js';

export function notFound(req, res, next) {
  next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`));
}

function mapPostgreSQLError(err) {
  switch (err?.code) {
    case 'P2002':
      return { status: 409, message: 'A record with this unique value already exists' };
    case 'P2003':
      return { status: 409, message: 'This record is referenced by other data' };
    case 'P2025':
      return { status: 404, message: 'Record not found' };
    case 'P2000':
      return { status: 422, message: 'A provided value is too long' };
    case 'P2005':
    case 'P2006':
    case 'P2007':
    case 'P2011':
    case 'P2012':
    case 'P2013':
      return { status: 422, message: 'Invalid data provided' };
    default:
      return null;
  }
}

function safeLogMessage(message) {
  if (!message) return undefined;
  return String(message)
    .replace(/postgres(?:ql)?:\/\/[^\s'\"]+/gi, '[REDACTED_DATABASE_URL]')
    .slice(0, 1000);
}

export function errorHandler(err, req, res, next) {
  const dbError = mapPostgreSQLError(err);
  const status = dbError?.status ?? err.statusCode ?? 500;
  const message = dbError?.message ?? err.message ?? 'Internal server error';

  // Log only safe error metadata. PostgreSQL query text, connection strings and
  // request credentials are intentionally not copied into structured logs.
  logger.error(
    {
      err: { name: err.name, code: err.code, message: safeLogMessage(err.message) },
      requestId: req.id,
    },
    'Request failed',
  );

  res.status(status).json({
    success: false,
    message: status >= 500 ? 'Internal server error' : message,
    ...(status < 500 && err.details ? { details: err.details } : {}),
    requestId: req.id,
  });
}
