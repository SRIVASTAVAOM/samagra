import { Router } from 'express';
import { AuthController } from './auth.controller';
import { authenticateToken } from '../../middlewares/auth.middleware';
import { forgotPasswordRateLimiter, loginRateLimiter } from '../../middlewares/rateLimit.middleware';

const router = Router();

router.get('/school-branding', AuthController.schoolBranding);
router.post('/login', loginRateLimiter, AuthController.login);
router.post('/logout', AuthController.logout);
router.get('/me', authenticateToken, AuthController.me);

// Self-service password reset is currently locked down until OTP/out-of-band verification is wired
router.get('/forgot-password/requirements', forgotPasswordRateLimiter, AuthController.forgotRequirements);
router.post('/forgot-password/requirements', forgotPasswordRateLimiter, AuthController.forgotRequirements);
router.post('/forgot-password/verify', forgotPasswordRateLimiter, AuthController.verifyForgotChallenge);
router.post('/forgot-password/reset', forgotPasswordRateLimiter, AuthController.resetPasswordWithToken);

// Inside-App: Authenticated User Change Password
router.post('/change-password', authenticateToken, AuthController.changePassword);

export default router;

