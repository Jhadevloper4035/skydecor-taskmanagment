import { Notification } from '../models/notification.model.js';
import { Task } from '../models/task.model.js';
import mongoose from 'mongoose';
import { User } from '../models/user.model.js';
import { env } from '../config/env.js';
import { recordAudit } from '../services/audit.service.js';
import { taskQueryFor } from '../services/task-access.service.js';

const UNREAD_STATUSES = ['sent', 'delivered'];
const MONITOR_ROLES = ['superadmin'];

async function hideInaccessibleTasks(notifications, user) {
  const isTaskNotification = (item) => Boolean(item.metadata?.taskId) || String(item.metadata?.type || '').startsWith('task.');
  const taskIds = [...new Set(notifications.filter(isTaskNotification).map((item) => String(item.metadata?.taskId || '')))];
  if (!taskIds.length) return notifications;
  const validIds = taskIds.filter((id) => mongoose.isValidObjectId(id));
  const tasks = validIds.length ? await Task.find(await taskQueryFor(user, { _id: { $in: validIds } })).select('_id').lean() : [];
  const visible = new Set(tasks.map((task) => String(task._id)));
  return notifications.map((item) => {
    if (!isTaskNotification(item) || visible.has(String(item.metadata?.taskId || ''))) return item;
    return { ...item, title: 'Task no longer available', body: '', metadata: {} };
  });
}

function senderFrom(user) {
  if (!user) return null;
  return {
    fromName: user.name || user.email || 'User',
    fromRole: user.role || 'user',
  };
}

function noteSender(notification, task) {
  const notificationTime = new Date(notification.createdAt).getTime();
  return [...(task.notes || [])]
    .filter((note) => new Date(note.createdAt).getTime() <= notificationTime + 5000)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0]?.createdBy;
}

function inferredSender(notification, task) {
  if (!task) return null;
  if (notification.metadata?.type === 'task.note') return noteSender(notification, task) || task.createdBy;
  if (notification.metadata?.type === 'task.updated') return task.completedBy || task.createdBy;
  return task.createdBy;
}

async function withSenderMetadata(notifications) {
  const taskIds = [
    ...new Set(
      notifications
        .filter((notification) => notification.metadata?.taskId && !notification.metadata?.fromName)
        .map((notification) => String(notification.metadata.taskId)),
    ),
  ];
  if (!taskIds.length) return notifications;

  const tasks = await Task.find({ _id: { $in: taskIds } })
    .populate('createdBy', 'name email role')
    .populate('completedBy', 'name email role')
    .populate('notes.createdBy', 'name email role')
    .lean();
  const taskById = new Map(tasks.map((task) => [String(task._id), task]));

  return notifications.map((notification) => {
    if (notification.metadata?.fromName || !notification.metadata?.taskId) return notification;
    const sender = senderFrom(inferredSender(notification, taskById.get(String(notification.metadata.taskId))));
    return sender ? { ...notification, metadata: { ...notification.metadata, ...sender } } : notification;
  });
}

export async function listUnreadNotifications(req, res) {
  const filter = {
    user: req.user._id,
    channel: 'in-app',
    status: { $in: UNREAD_STATUSES },
  };
  const [notifications, unreadCount] = await Promise.all([Notification.find(filter)
    .sort({ createdAt: -1 })
    .limit(20)
    .lean(), Notification.countDocuments(filter)]);

  return res.json({ data: await withSenderMetadata(await hideInaccessibleTasks(notifications, req.user)), unreadCount });
}

export async function listReminderNotifications(req, res) {
  const reminders = await Notification.find({ user: req.user._id, channel: 'in-app', status: { $in: UNREAD_STATUSES }, 'metadata.type': { $in: ['task.deadline-reminder', 'meeting.reminder', 'meeting.manual-reminder'] } })
    .select('title body metadata createdAt').sort({ createdAt: -1, _id: -1 }).limit(10).lean();
  return res.json({ data: await hideInaccessibleTasks(reminders, req.user) });
}

export async function listNotificationHistory(req, res) {
  const notifications = await Notification.find({
    user: req.user._id,
    channel: 'in-app',
  })
    .sort({ createdAt: -1 })
    .limit(1000)
    .lean();

  return res.json({ data: await withSenderMetadata(await hideInaccessibleTasks(notifications, req.user)) });
}

export async function markNotificationsRead(req, res) {
  const ids = Array.isArray(req.body.ids) ? req.body.ids : [];
  const markAll = req.body.all === true;
  if (!markAll && !ids.length) return res.json({ data: { modifiedCount: 0 } });

  const result = await Notification.updateMany(
    markAll
      ? { user: req.user._id, channel: 'in-app', status: { $in: UNREAD_STATUSES } }
      : { _id: { $in: ids }, user: req.user._id, channel: 'in-app', status: { $in: UNREAD_STATUSES } },
    { status: 'read', readAt: new Date() },
  );

  return res.json({ data: { modifiedCount: result.modifiedCount } });
}

export async function listFailedEmailNotifications(req, res) {
  if (!MONITOR_ROLES.includes(req.user.role)) return res.status(403).json({ error: { message: 'Forbidden' } });
  const notifications = await Notification.find({ channel: 'email', status: 'failed', $or: [{ deliveryAttempts: { $gte: 5 } }, { failureCode: 'RECIPIENT_UNAVAILABLE' }] })
    .populate('user', 'name email role')
    .sort({ failedAt: -1 })
    .limit(100)
    .lean();
  return res.json({ data: notifications });
}

export async function monitorNotifications(req, res) {
  if (!MONITOR_ROLES.includes(req.user?.role)) return res.status(403).json({ error: { message: 'Forbidden' } });
  const { channel = 'all', status = 'all', page = '1', type = 'all', search = '' } = req.query;
  const channels = ['all', 'email', 'in-app'];
  const statuses = ['all', 'pending', 'processing', 'sent', 'delivered', 'read', 'failed', 'cancelled'];
  const types = ['all', 'welcome', 'password-reset', 'task', 'meeting', 'project', 'milestone', 'other'];
  if (!channels.includes(channel) || !statuses.includes(status) || !types.includes(type) || typeof search !== 'string' || search.length > 100 || typeof page !== 'string' || !/^[1-9]\d{0,5}$/.test(page)) {
    return res.status(400).json({ error: { message: 'Invalid filters or page' } });
  }
  const filter = { channel: channel === 'all' ? { $in: ['email', 'in-app'] } : channel };
  if (status !== 'all') filter.status = status;
  if (search.trim()) filter.title = { $regex: search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  if (type === 'welcome') filter['metadata.template'] = 'welcome';
  else if (type === 'password-reset') filter['metadata.type'] = 'auth.password-reset';
  else if (type === 'meeting') filter['metadata.type'] = /^(meeting\.|project\.meeting\.)/;
  else if (type === 'project') filter['metadata.type'] = /^project\.(?!meeting\.)/;
  else if (type === 'task' || type === 'milestone') filter['metadata.type'] = new RegExp(`^${type}\\.`);
  else if (type === 'other') filter.$nor = [{ 'metadata.template': 'welcome' }, { 'metadata.type': /^(auth\.password-reset|task\.|meeting\.|project\.|milestone\.)/ }];
  const limit = 25;
  const [items, total, groups] = await Promise.all([
    Notification.find(filter).select('user recipientEmail channel title status createdAt sentAt failedAt nextAttemptAt deliveryAttempts failureCode metadata.type metadata.template')
      .populate('user', 'name email status').sort({ createdAt: -1, _id: -1 }).skip((Number(page) - 1) * limit).limit(limit).lean(),
    Notification.countDocuments(filter),
    Notification.aggregate([{ $match: { channel: { $in: ['email', 'in-app'] } } }, { $group: { _id: { channel: '$channel', status: '$status' }, count: { $sum: 1 } } }]),
  ]);
  return res.json({ data: { items, total, page: Number(page), limit, counts: groups, emailConfigured: env.email.enabled } });
}

export async function retryFailedEmail(req, res) {
  if (!MONITOR_ROLES.includes(req.user?.role)) return res.status(403).json({ error: { message: 'Forbidden' } });
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: { message: 'Invalid notification ID' } });
  if (!env.email.enabled) return res.status(503).json({ error: { message: 'Email is not configured' } });
  const notification = await Notification.findOne({ _id: req.params.id, channel: 'email', status: 'failed' }).select('user metadata.type');
  if (!notification) return res.status(409).json({ error: { message: 'Only failed emails can be retried' } });
  if (notification.metadata?.type === 'auth.password-reset') return res.status(409).json({ error: { message: 'Request a new password reset code instead' } });
  const recipient = await User.exists({ _id: notification.user, status: 'active', email: { $type: 'string', $ne: '' } });
  if (!recipient) return res.status(409).json({ error: { message: 'The recipient is inactive or has no email address' } });
  await recordAudit('notification', notification._id, 'email-retry-requested', req.user._id, 'Manual retry requested');
  const updated = await Notification.findOneAndUpdate(
    { _id: notification._id, channel: 'email', status: 'failed' },
    { $set: { status: 'pending', deliveryAttempts: 0 }, $unset: { nextAttemptAt: 1, failureCode: 1, failedAt: 1 } },
    { returnDocument: 'after' },
  );
  if (!updated) return res.status(409).json({ error: { message: 'This email is no longer available for retry' } });
  return res.json({ data: { message: 'Email queued for retry' } });
}
