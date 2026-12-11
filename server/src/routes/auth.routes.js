const express = require('express');
const { z } = require('zod');
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const { authLimiter } = require('../middleware/rateLimit');
const authController = require('../controllers/auth.controller');

const router = express.Router();

const registerSchema = {
  body: z
    .object({
      name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
      email: z.string().trim().email('Valid email is required').toLowerCase(),
      password: z.string().min(8, 'Password must be at least 8 characters').max(128),
      accountType: z.enum(['buyer', 'seller']).default('buyer'),
    })
    .strict(),
};

const loginSchema = {
  body: z
    .object({
      email: z.string().trim().email('Valid email is required').toLowerCase(),
      password: z.string().min(1, 'Password is required'),
    })
    .strict(),
};

const verifyEmailSchema = {
  body: z
    .object({
      token: z.string().trim().min(10, 'Invalid verification token'),
    })
    .strict(),
};

router.post('/register', authLimiter, validate(registerSchema), authController.register);
router.post('/login', authLimiter, validate(loginSchema), authController.login);
router.post('/refresh', authController.refresh);
router.post('/logout', authController.logout);
router.get('/me', authenticate, authController.me);
router.post('/verify-email', validate(verifyEmailSchema), authController.verifyEmail);
router.post('/resend-verification', authLimiter, authenticate, authController.resendVerification);

module.exports = router;
