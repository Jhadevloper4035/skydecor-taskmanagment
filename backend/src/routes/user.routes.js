import { Router } from 'express';
import {
  createUser,
  bulkCreateUsers,
  sendAccountEmails,
  sendUserWelcomeEmail,
  resetUserPassword,
  getUser,
  listHierarchyUsers,
  listUsers,
  updateUser,
} from '../controllers/user.controller.js';
import { asyncHandler } from '../middleware/async-handler.js';
import {
  authenticate,
  authorizeRoles,
} from '../middleware/auth.middleware.js';
import { rateLimit } from '../middleware/rate-limit.middleware.js';
import { createUserValidation, resetUserPasswordValidation, updateUserValidation, userIdValidation } from '../validators/user.validation.js';

export const userRouter = Router();

userRouter.get('/', asyncHandler(authenticate), authorizeRoles('admin', 'superadmin', 'director', 'manager', 'team-lead'), asyncHandler(listUsers));
userRouter.get('/hierarchy', asyncHandler(authenticate), authorizeRoles('admin', 'director', 'manager', 'team-lead'), asyncHandler(listHierarchyUsers));
userRouter.post('/superadmin', asyncHandler(authenticate), (_req, res) => res.status(403).json({ error: { message: 'Superadmin creation is unavailable' } }));
userRouter.post('/', asyncHandler(authenticate), authorizeRoles('admin', 'superadmin'), createUserValidation, asyncHandler(createUser));
userRouter.post('/bulk', asyncHandler(authenticate), authorizeRoles('admin'), asyncHandler(rateLimit({ scope: 'bulk-users', limit: 10, windowMs: 60 * 60 * 1000 })), asyncHandler(bulkCreateUsers));
userRouter.post('/account-emails', asyncHandler(authenticate), authorizeRoles('admin'), asyncHandler(rateLimit({ scope: 'account-emails', limit: 3, windowMs: 60 * 60 * 1000 })), asyncHandler(sendAccountEmails));
userRouter.post('/:id/welcome-email', asyncHandler(authenticate), authorizeRoles('admin'), asyncHandler(rateLimit({ scope: 'welcome-email', limit: 30, windowMs: 60 * 60 * 1000 })), userIdValidation, asyncHandler(sendUserWelcomeEmail));
userRouter.post('/:id/reset-password', asyncHandler(authenticate), authorizeRoles('admin'), asyncHandler(rateLimit({ scope: 'admin-password-reset', limit: 20, windowMs: 60 * 60 * 1000 })), resetUserPasswordValidation, asyncHandler(resetUserPassword));
userRouter.get('/:id', asyncHandler(authenticate), authorizeRoles('admin', 'director', 'manager'), userIdValidation, asyncHandler(getUser));
userRouter.patch('/:id', asyncHandler(authenticate), authorizeRoles('admin', 'director', 'manager'), updateUserValidation, asyncHandler(updateUser));
