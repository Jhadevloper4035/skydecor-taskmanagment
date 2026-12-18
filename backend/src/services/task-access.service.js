import { descendantIds } from './hierarchy.service.js';
import { Task } from '../models/task.model.js';
import mongoose from 'mongoose';

export async function taskQueryFor(user, extra = {}) {
  if (['admin', 'superadmin'].includes(user.role)) return extra;
  const visibleUserIds = await descendantIds(user._id);
  const visibility = [
    { assignee: { $in: visibleUserIds } },
    { createdBy: { $in: visibleUserIds } },
    { accountableOwner: user._id },
    { collaborators: user._id },
    { accessUsers: user._id },
  ];
  if (['director', 'manager', 'team-lead'].includes(user.role)) {
    visibility.push(
      { assignments: { $elemMatch: { assignee: user._id } } },
      { assignments: { $elemMatch: { previousAssignee: user._id } } },
    );
  }
  return { ...extra, $or: visibility };
}

export async function canAccessTask(user, taskId) {
  if (!user || user.status !== 'active' || !mongoose.isValidObjectId(taskId)) return false;
  return Boolean(await Task.exists(await taskQueryFor(user, { _id: taskId })));
}
