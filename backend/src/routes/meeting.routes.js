import { Router } from 'express';
import {
  addMeetingNote,
  cancelMeeting,
  completeMeeting,
  createMeeting,
  getMeeting,
  listMeetingParticipants,
  listMeetings,
  rescheduleMeeting,
  scheduleFollowUp,
  updateMeetingAttendees,
} from '../controllers/meeting.controller.js';
import { asyncHandler } from '../middleware/async-handler.js';
import { authenticate } from '../middleware/auth.middleware.js';

export const meetingRouter = Router();

meetingRouter.use(asyncHandler(authenticate));
meetingRouter.get('/', asyncHandler(listMeetings));
meetingRouter.get('/participants', asyncHandler(listMeetingParticipants));
meetingRouter.post('/', asyncHandler(createMeeting));
meetingRouter.get('/:id', asyncHandler(getMeeting));
meetingRouter.patch('/:id', asyncHandler(updateMeetingAttendees));
meetingRouter.post('/:id/reschedule', asyncHandler(rescheduleMeeting));
meetingRouter.post('/:id/cancel', asyncHandler(cancelMeeting));
meetingRouter.post('/:id/complete', asyncHandler(completeMeeting));
meetingRouter.post('/:id/notes', asyncHandler(addMeetingNote));
meetingRouter.post('/:id/follow-up', asyncHandler(scheduleFollowUp));
