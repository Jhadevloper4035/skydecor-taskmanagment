import { Router } from 'express';
import { createRole, deleteRole, listRoles, updateRole } from '../controllers/role.controller.js';
import { asyncHandler } from '../middleware/async-handler.js';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';

export const roleRouter = Router();

roleRouter.get('/', asyncHandler(authenticate), authorizeRoles('superadmin', 'admin', 'director', 'manager', 'team-lead'), asyncHandler(listRoles));
roleRouter.post('/', asyncHandler(authenticate), authorizeRoles('superadmin', 'admin'), asyncHandler(createRole));
roleRouter.patch('/:id', asyncHandler(authenticate), authorizeRoles('superadmin', 'admin'), asyncHandler(updateRole));
roleRouter.delete('/:id', asyncHandler(authenticate), authorizeRoles('superadmin', 'admin'), asyncHandler(deleteRole));
