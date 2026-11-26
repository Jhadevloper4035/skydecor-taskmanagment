import { Router } from 'express';
import {
  createDepartment,
  createMilestone,
  createProject,
  listDepartments,
  listMilestones,
  listProjects,
  getProject,
  updateProject,
  listProjectPeople,
} from '../controllers/project.controller.js';
import { asyncHandler } from '../middleware/async-handler.js';
import { authenticate } from '../middleware/auth.middleware.js';

export const projectRouter = Router();

projectRouter.use(asyncHandler(authenticate));
projectRouter.get('/departments', asyncHandler(listDepartments));
projectRouter.post('/departments', asyncHandler(createDepartment));
projectRouter.get('/people', asyncHandler(listProjectPeople));
projectRouter.get('/', asyncHandler(listProjects));
projectRouter.post('/', asyncHandler(createProject));
projectRouter.get('/milestones', asyncHandler(listMilestones));
projectRouter.post('/milestones', asyncHandler(createMilestone));
projectRouter.get('/:id', asyncHandler(getProject));
projectRouter.patch('/:id', asyncHandler(updateProject));
