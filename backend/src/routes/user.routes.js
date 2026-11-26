import { Router } from 'express';
import {
  createUser,
  getUser,
  listHierarchyUsers,
  listUsers,
  updateUser,
} from '../controllers/user.controller.js';
import { asyncHandler } from '../middleware/async-handler.js';
import {
  allowFirstSuperadminOrAdmin,
  authenticate,
  authorizeRoles,
} from '../middleware/auth.middleware.js';

export const userRouter = Router();

userRouter.get('/', asyncHandler(authenticate), authorizeRoles('superadmin', 'admin', 'director', 'manager', 'team-lead'), asyncHandler(listUsers));
userRouter.get('/hierarchy', asyncHandler(authenticate), authorizeRoles('superadmin', 'admin', 'director', 'manager', 'team-lead'), asyncHandler(listHierarchyUsers));
userRouter.post('/', asyncHandler(allowFirstSuperadminOrAdmin), asyncHandler(createUser));
userRouter.get('/:id', asyncHandler(authenticate), authorizeRoles('superadmin', 'admin', 'director', 'manager'), asyncHandler(getUser));
userRouter.patch('/:id', asyncHandler(authenticate), authorizeRoles('superadmin', 'admin', 'director', 'manager'), asyncHandler(updateUser));
