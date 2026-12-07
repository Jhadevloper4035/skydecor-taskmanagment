import { Router } from 'express';
import {
  createDepartment,
  createMilestone,
  createProject,
  listDepartments,
  listMilestones,
  listDelayedMilestones,
  listProjects,
  getProject,
  updateProject,
  listProjectPeople,
  listCollaboratorTeam,
  addCollaboratorTeam,
  submitMilestone,
  approveMilestone,
  declineMilestone,
} from '../controllers/project.controller.js';
import { asyncHandler } from '../middleware/async-handler.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { addProjectMeetingMinutes, changeProjectMeetingSchedule, completeProjectMeeting, createProjectMeeting, getProjectMeeting, listProjectMeetings, listUpcomingProjectMeetings } from '../controllers/project-meeting.controller.js';

export const projectRouter = Router();

projectRouter.use(asyncHandler(authenticate));
projectRouter.get('/departments', asyncHandler(listDepartments));
projectRouter.post('/departments', asyncHandler(createDepartment));

export function restrictAdminProjectChanges(req, res, next) {
  if (['admin', 'superadmin'].includes(req.user.role) && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return res.status(403).json({ error: { message: 'Administrators have read-only project access' } });
  }
  return next();
}

projectRouter.use(restrictAdminProjectChanges);
projectRouter.get('/people', asyncHandler(listProjectPeople));
projectRouter.get('/', asyncHandler(listProjects));
projectRouter.post('/', asyncHandler(createProject));
projectRouter.get('/milestones', asyncHandler(listMilestones));
projectRouter.get('/milestones/delayed', asyncHandler(listDelayedMilestones));
projectRouter.get('/meetings/upcoming', asyncHandler(listUpcomingProjectMeetings));
projectRouter.post('/milestones', asyncHandler(createMilestone));
projectRouter.post('/milestones/:id/submit', asyncHandler(submitMilestone));
projectRouter.post('/milestones/:id/approve', asyncHandler(approveMilestone));
projectRouter.post('/milestones/:id/decline', asyncHandler(declineMilestone));
projectRouter.get('/:id/collaborator-team', asyncHandler(listCollaboratorTeam));
projectRouter.post('/:id/collaborator-team', asyncHandler(addCollaboratorTeam));
projectRouter.get('/:id/meetings', asyncHandler(listProjectMeetings));
projectRouter.post('/:id/meetings', asyncHandler(createProjectMeeting));
projectRouter.get('/:id/meetings/:meetingId', asyncHandler(getProjectMeeting));
projectRouter.post('/:id/meetings/:meetingId/complete', asyncHandler(completeProjectMeeting));
projectRouter.post('/:id/meetings/:meetingId/minutes', asyncHandler(addProjectMeetingMinutes));
projectRouter.post('/:id/meetings/:meetingId/:action', asyncHandler(changeProjectMeetingSchedule));
projectRouter.get('/:id', asyncHandler(getProject));
projectRouter.patch('/:id', asyncHandler(updateProject));
