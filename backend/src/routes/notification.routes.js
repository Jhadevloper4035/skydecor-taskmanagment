import { Router } from 'express';
import { listFailedEmailNotifications, listNotificationHistory, listUnreadNotifications, markNotificationsRead, monitorNotifications, retryFailedEmail } from '../controllers/notification.controller.js';
import { asyncHandler } from '../middleware/async-handler.js';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';
import { rateLimit } from '../middleware/rate-limit.middleware.js';

export const notificationRouter = Router();

notificationRouter.use(asyncHandler(authenticate));
notificationRouter.get('/history', asyncHandler(listNotificationHistory));
notificationRouter.get('/unread', asyncHandler(listUnreadNotifications));
notificationRouter.post('/read', asyncHandler(markNotificationsRead));
notificationRouter.get('/email-failures', asyncHandler(listFailedEmailNotifications));
notificationRouter.get('/monitor', authorizeRoles('admin'), asyncHandler(monitorNotifications));
notificationRouter.post('/monitor/:id/retry', authorizeRoles('admin'), asyncHandler(rateLimit({ scope: 'notification-retry', limit: 60, windowMs: 60 * 60 * 1000 })), asyncHandler(retryFailedEmail));
