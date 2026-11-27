import { Task } from '../models/task.model.js';
import { registerWorker, runMonitoredWorker } from './service-monitor.service.js';

const HOUR = 60 * 60 * 1000;
const REMINDER_WINDOWS = [
  { kind: 'day', field: 'reminderDayFor', min: HOUR, max: 24 * HOUR, label: 'within one day' },
  { kind: 'hour', field: 'reminderHourFor', min: 0, max: HOUR, label: 'within one hour' },
];

export function currentTaskReminderFilter(taskId, metadata, now = new Date()) {
  return { _id: taskId, assignee: metadata.assigneeId, dueDate: { $eq: metadata.expectedDueAt, $gt: now }, status: { $nin: ['Review', 'Done'] }, archivedAt: null };
}

export async function processTaskReminders(now = new Date()) {
  for (const window of REMINDER_WINDOWS) {
    const candidates = await Task.find({
      status: { $nin: ['Review', 'Done'] },
      archivedAt: null,
      dueDate: { $gt: new Date(now.getTime() + window.min), $lte: new Date(now.getTime() + window.max) },
      $expr: { $ne: [{ $ifNull: [`$${window.field}`, null] }, '$assignee'] },
    }).select('_id ticketNumber title assignee dueDate').sort({ dueDate: 1, _id: 1 }).limit(100).lean();
    for (const task of candidates) {
      const metadata = { type: 'task.deadline-reminder', taskId: task._id, assigneeId: task.assignee, expectedDueAt: task.dueDate, reminderWindow: window.kind, fromName: 'Task reminders', fromRole: 'system' };
      await Task.updateOne(
        { ...currentTaskReminderFilter(task._id, metadata, now), [window.field]: { $ne: task.assignee } },
        { $set: { [window.field]: task.assignee }, $push: { notificationOutbox: { recipients: [task.assignee], title: `Task deadline reminder: ${task.ticketNumber || 'Task'}`, body: `Please submit "${task.title}" for review. Its deadline is ${window.label} (${task.dueDate.toISOString()}).`, metadata } } },
        { timestamps: false },
      );
    }
  }
}

export function startTaskReminderWorker() {
  registerWorker('task reminders', 60_000);
  const run = () => runMonitoredWorker('task reminders', processTaskReminders).catch(() => console.error('Task reminder worker failed'));
  run();
  const timer = setInterval(run, 60 * 1000);
  timer.unref();
  return timer;
}
