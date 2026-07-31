import { Router } from 'express';
import { createRole, listRoles } from '../controllers/role.controller.js';
import { asyncHandler } from '../middleware/async-handler.js';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';

export const roleRouter = Router();

roleRouter.use(asyncHandler(authenticate), authorizeRoles('superadmin', 'admin'));
roleRouter.get('/', asyncHandler(listRoles));
roleRouter.post('/', asyncHandler(createRole));
