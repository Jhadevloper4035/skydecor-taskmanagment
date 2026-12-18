import { Project } from '../models/project.model.js';
import { Milestone } from '../models/milestone.model.js';
import { Meeting } from '../models/meeting.model.js';
import { Task } from '../models/task.model.js';
import { queueNotificationDeliveries } from './notification.service.js';
import { currentReminderFilter } from './meeting-reminder.service.js';
import { currentTaskReminderFilter } from './task-reminder.service.js';
import { User } from '../models/user.model.js';
import { registerWorker, runMonitoredWorker } from './service-monitor.service.js';
import { canAccessTask } from './task-access.service.js';

export async function processProjectNotifications() {
  const projects = await Project.find({ 'notificationOutbox._id': { $exists: true } })
    .select('notificationOutbox owner members viewers status').limit(100).lean();
  let failed = false;
  for (const project of projects) {
    for (const event of project.notificationOutbox) {
      try {
        const allowed = new Set(project.status === 'active' ? [project.owner, ...(project.members || []), ...(project.viewers || [])].map(String) : []);
        await queueNotificationDeliveries(event.recipients.filter((recipient) => allowed.has(String(recipient))), {
          title: event.title,
          body: event.body,
          metadata: event.metadata,
          idempotencyKey: `project-event:${event._id}`,
        });
        await Project.updateOne({ _id: project._id }, { $pull: { notificationOutbox: { _id: event._id } } }, { timestamps: false });
      } catch {
        failed = true;
        console.error('Project notification delivery could not be queued');
      }
    }
  }
  if (failed) throw new Error('Project notifications could not all be queued');
}

export async function processOtherNotifications() {
  let failed = false;
  for (const model of [Milestone, Task, Meeting]) {
    try {
      const documents = await model.find({ 'notificationOutbox._id': { $exists: true } })
        .setOptions({ withArchived: true }).select('notificationOutbox').limit(100).lean();
      for (const document of documents) {
        for (const event of document.notificationOutbox) {
          try {
            let recipients = event.recipients;
            if (model === Task) {
              const users = await User.find({ _id: { $in: recipients }, status: 'active' }).select('_id role status');
              const eligible = await Promise.all(users.map(async (user) => await canAccessTask(user, document._id) ? String(user._id) : null));
              const allowed = new Set(eligible.filter(Boolean));
              recipients = recipients.filter((recipient) => allowed.has(String(recipient)));
            }
            if (model === Task && event.metadata?.type === 'task.deadline-reminder') {
              const [current, activeUser] = await Promise.all([Task.exists(currentTaskReminderFilter(document._id, event.metadata)), User.exists({ _id: event.metadata.assigneeId, status: 'active' })]);
              if (!current || !activeUser) {
                await model.updateOne({ _id: document._id }, { $pull: { notificationOutbox: { _id: event._id } } }, { timestamps: false, withArchived: true });
                continue;
              }
            }
            if (model === Meeting && event.metadata?.type === 'meeting.manual-reminder') {
              const meeting = await Meeting.findOne(currentReminderFilter(document._id, event.metadata)).select('organizer attendees').lean();
              const participants = new Set(meeting ? [meeting.organizer, ...(meeting.attendees || [])].filter(Boolean).map(String) : []);
              recipients = recipients.filter((recipient) => participants.has(String(recipient)));
            }
            if (model === Meeting && event.metadata?.projectId) {
              const project = await Project.findOne({ _id: event.metadata.projectId, status: 'active' }).select('owner members viewers').lean();
              const allowed = new Set(project ? [project.owner, ...project.members, ...project.viewers].map(String) : []);
              recipients = recipients.filter((recipient) => allowed.has(String(recipient)));
            }
            if (model === Meeting && ['meeting.reminder', 'meeting.manual-reminder'].includes(event.metadata?.type)) {
              const active = await Meeting.exists(currentReminderFilter(document._id, event.metadata));
              if (!active) {
                await model.updateOne({ _id: document._id }, { $pull: { notificationOutbox: { _id: event._id } } }, { timestamps: false });
                continue;
              }
            }
            const idempotencyKey = model === Task && event.metadata?.type === 'task.deadline-reminder'
              ? `task-reminder:${document._id}:${event.metadata.assigneeId}:${event.metadata.reminderWindow}`
              : model === Meeting && event.metadata?.type === 'meeting.reminder' && event.metadata.reminderVersion
                ? `meeting-reminder:${document._id}:${event.metadata.reminderVersion}`
                : `${model.modelName}-event:${event._id}`;
            await queueNotificationDeliveries(recipients, { ...event, idempotencyKey });
            await model.updateOne({ _id: document._id }, { $pull: { notificationOutbox: { _id: event._id } } }, { timestamps: false, withArchived: true });
          } catch {
            failed = true;
            console.error(`${model.modelName} notification delivery could not be queued`);
          }
        }
      }
    } catch {
      failed = true;
      console.error(`${model.modelName} notification worker failed`);
    }
  }
  if (failed) throw new Error('Notifications could not all be queued');
}

export function startProjectNotificationWorker() {
  registerWorker('project notification queue', 5000);
  registerWorker('notification queue', 5000);
  const run = () => {
    runMonitoredWorker('project notification queue', processProjectNotifications).catch(() => console.error('Project notification worker failed'));
    runMonitoredWorker('notification queue', processOtherNotifications).catch(() => console.error('Notification worker failed'));
  };
  run();
  const timer = setInterval(run, 5000);
  timer.unref();
  return timer;
}
