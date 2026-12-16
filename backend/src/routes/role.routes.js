import { Router } from 'express';
import { createRole, deleteRole, listRoles, updateRole } from '../controllers/role.controller.js';
import { asyncHandler } from '../middleware/async-handler.js';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';
import { idValidation, roleCreateValidation, roleUpdateValidation } from '../validators/work.validation.js';

export const roleRouter = Router();

roleRouter.get('/', asyncHandler(authenticate), authorizeRoles('admin', 'director', 'manager', 'team-lead'), asyncHandler(listRoles));
roleRouter.post('/', asyncHandler(authenticate), authorizeRoles('admin'), roleCreateValidation, asyncHandler(createRole));
roleRouter.patch('/:id', asyncHandler(authenticate), authorizeRoles('admin'), roleUpdateValidation, asyncHandler(updateRole));
roleRouter.delete('/:id', asyncHandler(authenticate), authorizeRoles('admin'), idValidation, asyncHandler(deleteRole));
