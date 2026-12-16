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
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';
import { createProjectMeetingValidation, createProjectValidation, departmentValidation, idValidation, meetingActionValidation, meetingMinutesValidation, milestoneDeclineValidation, milestoneValidation, projectMeetingIdValidation, projectPeopleValidation, updateProjectValidation } from '../validators/work.validation.js';
import { addProjectMeetingMinutes, changeProjectMeetingSchedule, completeProjectMeeting, createProjectMeeting, getProjectMeeting, listProjectMeetings, listUpcomingProjectMeetings } from '../controllers/project-meeting.controller.js';

export const projectRouter = Router();

projectRouter.use(asyncHandler(authenticate));
projectRouter.get('/departments', asyncHandler(listDepartments));
projectRouter.post('/departments', authorizeRoles('admin'), departmentValidation, asyncHandler(createDepartment));

export function restrictAdminProjectChanges(req, res, next) {
  if (['admin', 'superadmin'].includes(req.user.role) && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return res.status(403).json({ error: { message: 'Administrators have read-only project access' } });
  }
  return next();
}

projectRouter.use(restrictAdminProjectChanges);
projectRouter.get('/people', asyncHandler(listProjectPeople));
projectRouter.get('/', asyncHandler(listProjects));
projectRouter.post('/', createProjectValidation, asyncHandler(createProject));
projectRouter.get('/milestones', asyncHandler(listMilestones));
projectRouter.get('/milestones/delayed', asyncHandler(listDelayedMilestones));
projectRouter.get('/meetings/upcoming', asyncHandler(listUpcomingProjectMeetings));
projectRouter.post('/milestones', milestoneValidation, asyncHandler(createMilestone));
projectRouter.post('/milestones/:id/submit', idValidation, asyncHandler(submitMilestone));
projectRouter.post('/milestones/:id/approve', idValidation, asyncHandler(approveMilestone));
projectRouter.post('/milestones/:id/decline', milestoneDeclineValidation, asyncHandler(declineMilestone));
projectRouter.get('/:id/collaborator-team', idValidation, asyncHandler(listCollaboratorTeam));
projectRouter.post('/:id/collaborator-team', projectPeopleValidation, asyncHandler(addCollaboratorTeam));
projectRouter.get('/:id/meetings', idValidation, asyncHandler(listProjectMeetings));
projectRouter.post('/:id/meetings', createProjectMeetingValidation, asyncHandler(createProjectMeeting));
projectRouter.get('/:id/meetings/:meetingId', projectMeetingIdValidation, asyncHandler(getProjectMeeting));
projectRouter.post('/:id/meetings/:meetingId/complete', projectMeetingIdValidation, asyncHandler(completeProjectMeeting));
projectRouter.post('/:id/meetings/:meetingId/minutes', meetingMinutesValidation, asyncHandler(addProjectMeetingMinutes));
projectRouter.post('/:id/meetings/:meetingId/:action', meetingActionValidation, asyncHandler(changeProjectMeetingSchedule));
projectRouter.get('/:id', idValidation, asyncHandler(getProject));
projectRouter.patch('/:id', updateProjectValidation, asyncHandler(updateProject));
