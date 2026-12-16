import { Router } from 'express';
import { listFailedEmailNotifications, listNotificationHistory, listReminderNotifications, listUnreadNotifications, markNotificationsRead, monitorNotifications, retryFailedEmail } from '../controllers/notification.controller.js';
import { asyncHandler } from '../middleware/async-handler.js';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';
import { rateLimit } from '../middleware/rate-limit.middleware.js';
import { databaseHealth } from '../config/db.js';
import { env } from '../config/env.js';
import { Project } from '../models/project.model.js';
import { Milestone } from '../models/milestone.model.js';
import { Task } from '../models/task.model.js';
import { Meeting } from '../models/meeting.model.js';
import { Notification } from '../models/notification.model.js';
import { storageHealth, workerHealth } from '../services/service-monitor.service.js';
import { idValidation, notificationReadValidation } from '../validators/work.validation.js';

export const notificationRouter = Router();

notificationRouter.use(asyncHandler(authenticate));
notificationRouter.get('/history', asyncHandler(listNotificationHistory));
notificationRouter.get('/unread', asyncHandler(listUnreadNotifications));
notificationRouter.get('/reminders', asyncHandler(listReminderNotifications));
notificationRouter.post('/read', notificationReadValidation, asyncHandler(markNotificationsRead));
notificationRouter.get('/email-failures', asyncHandler(listFailedEmailNotifications));
notificationRouter.get('/monitor', authorizeRoles('superadmin'), asyncHandler(monitorNotifications));
export async function serviceHealth(req, res) {
  if (req.user?.role !== 'superadmin') return res.status(403).json({ error: { message: 'Forbidden' } });
  const pending = { 'notificationOutbox._id': { $exists: true } };
  const [projects, milestones, tasks, meetings, lastSent, lastFailed, failedCount] = await Promise.all([
    Project.countDocuments(pending), Milestone.countDocuments(pending), Task.countDocuments(pending).setOptions({ withArchived: true }), Meeting.countDocuments(pending),
    Notification.findOne({ channel: 'email', sentAt: { $exists: true } }).sort({ sentAt: -1 }).select('sentAt').lean(),
    Notification.findOne({ channel: 'email', status: 'failed' }).sort({ failedAt: -1 }).select('failedAt failureCode').lean(),
    Notification.countDocuments({ channel: 'email', status: 'failed' }),
  ]);
  return res.json({ data: { database: databaseHealth().state, storage: storageHealth(), workers: workerHealth(), emailConfigured: env.email.enabled, email: { lastAcceptedAt: lastSent?.sentAt || null, lastFailureAt: lastFailed?.failedAt || null, failureCode: lastFailed?.failureCode || null, failedCount }, projectsWithPendingNotifications: projects, pendingNotificationRecords: { projects, milestones, tasks, meetings } } });
}
notificationRouter.get('/service-health', authorizeRoles('superadmin'), asyncHandler(serviceHealth));
notificationRouter.post('/monitor/:id/retry', authorizeRoles('superadmin'), asyncHandler(rateLimit({ scope: 'notification-retry', limit: 60, windowMs: 60 * 60 * 1000 })), idValidation, asyncHandler(retryFailedEmail));
