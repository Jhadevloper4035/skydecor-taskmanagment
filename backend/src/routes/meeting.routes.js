import { Router } from 'express';
import {
  addMeetingNote,
  cancelMeeting,
  completeMeeting,
  getMeeting,
  getMeetingDashboardSummary,
  listMeetingParticipants,
  listMeetings,
  monitorMeetings,
  sendMeetingReminder,
  rescheduleMeeting,
  updateMeetingAttendees,
} from '../controllers/meeting.controller.js';
import { asyncHandler } from '../middleware/async-handler.js';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';
import { rateLimit } from '../middleware/rate-limit.middleware.js';
import { idValidation, meetingNoteValidation, meetingScheduleValidation, updateMeetingValidation } from '../validators/work.validation.js';

export const meetingRouter = Router();

meetingRouter.use(asyncHandler(authenticate));
meetingRouter.get('/', asyncHandler(listMeetings));
meetingRouter.get('/monitor', authorizeRoles('admin'), asyncHandler(monitorMeetings));
meetingRouter.get('/participants', asyncHandler(listMeetingParticipants));
meetingRouter.get('/dashboard-summary', asyncHandler(getMeetingDashboardSummary));
meetingRouter.post('/:id/reminder', authorizeRoles('admin'), asyncHandler(rateLimit({ scope: 'meeting-manual-reminder', limit: 30, windowMs: 60 * 60 * 1000, byAccountOnly: true })), idValidation, asyncHandler(sendMeetingReminder));
meetingRouter.get('/:id', idValidation, asyncHandler(getMeeting));
meetingRouter.patch('/:id', updateMeetingValidation, asyncHandler(updateMeetingAttendees));
meetingRouter.post('/:id/reschedule', meetingScheduleValidation, asyncHandler(rescheduleMeeting));
meetingRouter.post('/:id/cancel', meetingScheduleValidation, asyncHandler(cancelMeeting));
meetingRouter.post('/:id/complete', meetingScheduleValidation, asyncHandler(completeMeeting));
meetingRouter.post('/:id/notes', meetingNoteValidation, asyncHandler(addMeetingNote));
