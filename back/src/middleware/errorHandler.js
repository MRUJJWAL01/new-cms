import { ApiError } from '../utils/apiError.js';
import logger from '../config/logger.js';

export function notFound(req, res, next) {
  next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`));
}

const constraintMessages = {
  Purchase_payment_status_check: 'Purchase payment status is invalid. Allowed values are UNPAID, PARTIALLY_PAID and PAID.',
  Purchase_paymentStatus_valid: 'Purchase payment status is invalid. Allowed values are UNPAID, PARTIALLY_PAID and PAID.',
  Purchase_type_check: 'Purchase type is invalid.',
  Purchase_type_valid: 'Purchase type is invalid.',
  Purchase_balanceDue_nonnegative: 'Payment allocations cannot exceed the purchase total.',
  Purchase_discount_nonnegative: 'Discount cannot be negative.',
  Purchase_other_charges_nonnegative: 'Other charges cannot be negative.',
  Purchase_amountPaid_nonnegative: 'Paid amount cannot be negative.',
  PurchaseItem_quantity_positive: 'Purchase item quantity must be greater than zero.',
  PurchaseItem_money_nonnegative: 'Purchase item rate and amount cannot be negative.',
};

function mapPostgreSQLError(err) {
  if (err?.constraint && constraintMessages[err.constraint]) {
    return { status: 422, message: constraintMessages[err.constraint], details: [{ type: 'database_constraint', constraint: err.constraint }] };
  }
  switch (err?.code) {
    case 'P2002': return { status: 409, message: 'A record with this unique value already exists' };
    case 'P2003': return { status: 409, message: 'This record is referenced by other data' };
    case 'P2025': return { status: 404, message: 'Record not found' };
    case 'P2000': return { status: 422, message: 'A provided value is too long' };
    case 'P2005':
    case 'P2006':
    case 'P2007':
    case 'P2011':
    case 'P2012':
    case 'P2013': return { status: 422, message: 'The submitted data violates a validation rule. Check the field details and try again.' };
    default: return null;
  }
}

function safeLogMessage(message) {
  if (!message) return undefined;
  return String(message).replace(/postgres(?:ql)?:\/\/[^\s'\"]+/gi, '[REDACTED_DATABASE_URL]').slice(0, 1000);
}

function normalizeValidationDetails(details) {
  if (!Array.isArray(details)) return details;
  return details.map(item => ({
    field: item.path || item.param || item.field || null,
    message: item.msg || item.message || 'Invalid value',
    ...(item.location ? { location: item.location } : {}),
    ...(item.type ? { type: item.type } : {}),
  }));
}

export function errorHandler(err, req, res, next) {
  const dbError = mapPostgreSQLError(err);
  const status = dbError?.status ?? err.statusCode ?? 500;
  const message = dbError?.message ?? err.message ?? 'Internal server error';
  const details = normalizeValidationDetails(dbError?.details ?? err.details);

  logger.error({
    err: {
      name: err.name,
      code: err.code,
      message: safeLogMessage(err.message),
      constraint: err.constraint,
      table: err.table,
      column: err.column,
      detail: safeLogMessage(err.detail),
    },
    requestId: req.id,
    method: req.method,
    endpoint: req.originalUrl,
    status,
  }, 'Request failed');

  res.status(status).json({
    success: false,
    message: status >= 500 ? 'Internal server error' : message,
    ...(details ? { details } : {}),
  });
}
