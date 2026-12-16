import { Router } from 'express';
import {
  addTaskNote,
  createTask,
  delegateTask,
  deleteTask,
  getTask,
  getMyCompletionSummary,
  getProjectTaskSummary,
  getDashboardTaskSummary,
  listArchivedTasks,
  listReviewQueue,
  listTaskLeaderboard,
  listTaskAudit,
  listTaskAssignees,
  listTaskParticipants,
  listTaskChildren,
  listTasks,
  updateTask,
  rejectTask,
  restoreTask,
  submitTaskForReview,
} from '../controllers/task.controller.js';
import { asyncHandler } from '../middleware/async-handler.js';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';
import { createTaskValidation, delegateTaskValidation, idValidation, taskArchiveValidation, taskNoteValidation, taskRejectValidation, taskSubmissionValidation, updateTaskValidation } from '../validators/work.validation.js';

export const taskRouter = Router();

taskRouter.use(asyncHandler(authenticate));
export function restrictAdminTaskChanges(req, res, next) {
  if (['admin', 'superadmin'].includes(req.user.role) && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return res.status(403).json({ error: { message: 'Administrators have read-only task access' } });
  }
  return next();
}
taskRouter.use(restrictAdminTaskChanges);
taskRouter.get('/', asyncHandler(listTasks));
taskRouter.get('/assignees', asyncHandler(listTaskAssignees));
taskRouter.get('/participants', asyncHandler(listTaskParticipants));
taskRouter.get('/reviews', asyncHandler(listReviewQueue));
taskRouter.get('/leaderboard', asyncHandler(listTaskLeaderboard));
taskRouter.get('/archived', asyncHandler(listArchivedTasks));
taskRouter.get('/my-completion-summary', authorizeRoles('manager'), asyncHandler(getMyCompletionSummary));
taskRouter.get('/dashboard-summary', asyncHandler(getDashboardTaskSummary));
taskRouter.get('/project/:projectId/summary', asyncHandler(getProjectTaskSummary));
taskRouter.post('/', createTaskValidation, asyncHandler(createTask));
taskRouter.get('/:id/children', idValidation, asyncHandler(listTaskChildren));
taskRouter.post('/:id/delegations', delegateTaskValidation, asyncHandler(delegateTask));
taskRouter.post('/:id/submissions', taskSubmissionValidation, asyncHandler(submitTaskForReview));
taskRouter.get('/:id', idValidation, asyncHandler(getTask));
taskRouter.patch('/:id', updateTaskValidation, asyncHandler(updateTask));
taskRouter.post('/:id/reject', taskRejectValidation, asyncHandler(rejectTask));
taskRouter.post('/:id/restore', idValidation, asyncHandler(restoreTask));
taskRouter.get('/:id/audit', idValidation, asyncHandler(listTaskAudit));
taskRouter.post('/:id/notes', taskNoteValidation, asyncHandler(addTaskNote));
taskRouter.delete('/:id', taskArchiveValidation, asyncHandler(deleteTask));
