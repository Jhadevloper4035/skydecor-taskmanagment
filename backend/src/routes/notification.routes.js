import { Router } from 'express';
import { listFailedEmailNotifications, listNotificationHistory, listUnreadNotifications, markNotificationsRead } from '../controllers/notification.controller.js';
import { asyncHandler } from '../middleware/async-handler.js';
import { authenticate } from '../middleware/auth.middleware.js';

export const notificationRouter = Router();

notificationRouter.use(asyncHandler(authenticate));
notificationRouter.get('/history', asyncHandler(listNotificationHistory));
notificationRouter.get('/unread', asyncHandler(listUnreadNotifications));
notificationRouter.post('/read', asyncHandler(markNotificationsRead));
notificationRouter.get('/email-failures', asyncHandler(listFailedEmailNotifications));
