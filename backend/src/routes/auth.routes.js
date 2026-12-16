import { Router } from 'express';
import { changePassword, login, logout, me, refresh, requestPasswordReset, resetPassword } from '../controllers/auth.controller.js';
import { asyncHandler } from '../middleware/async-handler.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { rateLimit } from '../middleware/rate-limit.middleware.js';
import { setupAdmin, setupStatus } from '../controllers/setup.controller.js';
import { changePasswordValidation, confirmPasswordResetValidation, loginValidation, refreshTokenValidation, requestPasswordResetValidation } from '../validators/user.validation.js';

export const authRouter = Router();

authRouter.get('/setup/status', asyncHandler(rateLimit({ scope: 'setup-status', limit: 30, windowMs: 15 * 60 * 1000, byIpOnly: true })), asyncHandler(setupStatus));
authRouter.post('/setup', asyncHandler(rateLimit({ scope: 'setup', limit: 5, windowMs: 15 * 60 * 1000, byIpOnly: true })), asyncHandler(setupAdmin));
authRouter.post('/login', asyncHandler(rateLimit({ scope: 'login-ip', limit: 100, windowMs: 15 * 60 * 1000, byIpOnly: true, skipSuccessful: true })), asyncHandler(rateLimit({ scope: 'login-account', limit: 10, windowMs: 15 * 60 * 1000, byAccountOnly: true, skipSuccessful: true })), loginValidation, asyncHandler(login));
authRouter.post('/refresh', asyncHandler(rateLimit({ scope: 'refresh', limit: 60, windowMs: 15 * 60 * 1000 })), refreshTokenValidation, asyncHandler(refresh));
authRouter.post('/logout', refreshTokenValidation, asyncHandler(logout));
authRouter.post('/password-reset/request', asyncHandler(rateLimit({ scope: 'password-reset-request', limit: 5, windowMs: 60 * 60 * 1000 })), asyncHandler(rateLimit({ scope: 'password-reset-request-account', limit: 10, windowMs: 60 * 60 * 1000, byAccountOnly: true })), requestPasswordResetValidation, asyncHandler(requestPasswordReset));
authRouter.post('/password-reset/confirm', asyncHandler(rateLimit({ scope: 'password-reset-confirm', limit: 10, windowMs: 15 * 60 * 1000 })), asyncHandler(rateLimit({ scope: 'password-reset-confirm-account', limit: 10, windowMs: 15 * 60 * 1000, byAccountOnly: true })), confirmPasswordResetValidation, asyncHandler(resetPassword));
authRouter.post('/change-password', asyncHandler(authenticate), asyncHandler(rateLimit({ scope: 'change-password', limit: 5, windowMs: 15 * 60 * 1000 })), changePasswordValidation, asyncHandler(changePassword));
authRouter.get('/me', asyncHandler(authenticate), me);
