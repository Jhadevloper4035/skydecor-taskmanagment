import { Notification } from '../models/notification.model.js';
import { Task } from '../models/task.model.js';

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
  const notifications = await Notification.find({
    user: req.user._id,
    channel: 'in-app',
    status: { $ne: 'read' },
  })
    .sort({ createdAt: 1 })
    .limit(20)
    .lean();

  return res.json({ data: await withSenderMetadata(notifications) });
}

export async function markNotificationsRead(req, res) {
  const ids = Array.isArray(req.body.ids) ? req.body.ids : [];
  if (!ids.length) return res.json({ data: { modifiedCount: 0 } });

  const result = await Notification.updateMany(
    { _id: { $in: ids }, user: req.user._id },
    { status: 'read', readAt: new Date() },
  );

  return res.json({ data: { modifiedCount: result.modifiedCount } });
}
