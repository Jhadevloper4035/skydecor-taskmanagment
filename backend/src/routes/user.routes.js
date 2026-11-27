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
import { createSuperadmin } from '../controllers/setup.controller.js';

export const userRouter = Router();

userRouter.get('/', asyncHandler(authenticate), authorizeRoles('admin', 'director', 'manager', 'team-lead'), asyncHandler(listUsers));
userRouter.get('/hierarchy', asyncHandler(authenticate), authorizeRoles('admin', 'director', 'manager', 'team-lead'), asyncHandler(listHierarchyUsers));
userRouter.post('/superadmin', asyncHandler(authenticate), authorizeRoles('admin'), asyncHandler(rateLimit({ scope: 'create-superadmin', limit: 5, windowMs: 60 * 60 * 1000 })), asyncHandler(createSuperadmin));
userRouter.post('/', asyncHandler(authenticate), authorizeRoles('admin'), asyncHandler(createUser));
userRouter.post('/bulk', asyncHandler(authenticate), authorizeRoles('admin'), asyncHandler(rateLimit({ scope: 'bulk-users', limit: 10, windowMs: 60 * 60 * 1000 })), asyncHandler(bulkCreateUsers));
userRouter.post('/account-emails', asyncHandler(authenticate), authorizeRoles('admin'), asyncHandler(rateLimit({ scope: 'account-emails', limit: 3, windowMs: 60 * 60 * 1000 })), asyncHandler(sendAccountEmails));
userRouter.post('/:id/welcome-email', asyncHandler(authenticate), authorizeRoles('admin'), asyncHandler(rateLimit({ scope: 'welcome-email', limit: 30, windowMs: 60 * 60 * 1000 })), asyncHandler(sendUserWelcomeEmail));
userRouter.post('/:id/reset-password', asyncHandler(authenticate), authorizeRoles('admin'), asyncHandler(rateLimit({ scope: 'admin-password-reset', limit: 20, windowMs: 60 * 60 * 1000 })), asyncHandler(resetUserPassword));
userRouter.get('/:id', asyncHandler(authenticate), authorizeRoles('admin', 'director', 'manager'), asyncHandler(getUser));
userRouter.patch('/:id', asyncHandler(authenticate), authorizeRoles('admin', 'director', 'manager'), asyncHandler(updateUser));
