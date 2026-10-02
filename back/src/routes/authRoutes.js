import { Router } from 'express';
import { body } from 'express-validator';
import { asyncHandler } from '../utils/asyncHandler.js';
import { authLimiter } from '../middleware/security.js';
import { validate } from '../middleware/validation.js';
import { requireAuth, requireAuthForPasswordChange } from '../middleware/auth.js';
import * as controller from '../controllers/authController.js';

const router = Router();

// Preserve the local part exactly (apart from case). express-validator's
// normalizeEmail() removes dots from Gmail addresses by default, which makes
// the validated value differ from the email stored for the user.
const email = body('email').trim().isEmail().toLowerCase();
const password = body('password').isString().isLength({ min: 8, max: 128 });
const name = body('name').isString().trim().isLength({ min: 2, max: 80 });

router.post(
  '/register',
  authLimiter,
  [name, email, password, body('mobile').optional().isString().trim().isLength({ max: 20 })],
  validate,
  asyncHandler(controller.register)
);

router.post(
  '/login',
  authLimiter,
  [email, password],
  validate,
  asyncHandler(controller.login)
);

router.post('/forgot-password', authLimiter, [email], validate, asyncHandler(controller.forgotPassword));
router.post('/reset-password', authLimiter, [body('token').isString().isLength({min:20,max:500}), body('newPassword').isString().isLength({min:8,max:128})], validate, asyncHandler(controller.resetPassword));

router.post('/refresh', authLimiter, asyncHandler(controller.refresh));
router.post('/logout', asyncHandler(controller.logout));
router.post('/change-password', requireAuthForPasswordChange, [body('currentPassword').isString().isLength({min:8,max:128}),body('newPassword').isString().isLength({min:8,max:128})], validate, asyncHandler(controller.changePassword));
router.get('/me', requireAuthForPasswordChange, asyncHandler(controller.me));

export default router;
