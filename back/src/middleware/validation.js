import { validationResult } from 'express-validator';
import { ApiError } from '../utils/apiError.js';

const normalize = error => ({
  field: error.path || error.param || 'body',
  message: error.msg || 'Invalid value',
  location: error.location || 'body',
  ...(error.value !== undefined && error.value !== null && typeof error.value !== 'object' ? { value: error.value } : {})
});

export function validate(req, res, next) {
  const result = validationResult(req);
  if (!result.isEmpty()) {
    const details=result.array().map(normalize);
    const first=details[0];
    const message=details.length===1 ? `${first.field}: ${first.message}` : `Validation failed: ${first.field}: ${first.message}`;
    return next(new ApiError(422, message, details));
  }
  next();
}
