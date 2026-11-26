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
  authenticate,
  authorizeRoles,
} from '../middleware/auth.middleware.js';

export const userRouter = Router();

userRouter.get('/', asyncHandler(authenticate), authorizeRoles('admin', 'director', 'manager', 'team-lead'), asyncHandler(listUsers));
userRouter.get('/hierarchy', asyncHandler(authenticate), authorizeRoles('admin', 'director', 'manager', 'team-lead'), asyncHandler(listHierarchyUsers));
userRouter.post('/', asyncHandler(authenticate), authorizeRoles('admin'), asyncHandler(createUser));
userRouter.get('/:id', asyncHandler(authenticate), authorizeRoles('admin', 'director', 'manager'), asyncHandler(getUser));
userRouter.patch('/:id', asyncHandler(authenticate), authorizeRoles('admin', 'director', 'manager'), asyncHandler(updateUser));
