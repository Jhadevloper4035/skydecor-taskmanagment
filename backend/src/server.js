import { app } from './app.js';
import { connectDatabase } from './config/db.js';
import { env } from './config/env.js';
import { startMeetingReminderWorker } from './services/meeting-reminder.service.js';
import { startTaskReminderWorker } from './services/task-reminder.service.js';
import { startEmailRetryWorker } from './services/notification.service.js';
import { startProjectNotificationWorker } from './services/project-notification-outbox.service.js';
import { Project } from './models/project.model.js';
import { Notification } from './models/notification.model.js';
import { Milestone } from './models/milestone.model.js';
import { Meeting } from './models/meeting.model.js';
import { Task } from './models/task.model.js';
import { startServiceMonitor } from './services/service-monitor.service.js';

async function start() {
  await connectDatabase();
  await Promise.all([Project.init(), Notification.init(), Milestone.init(), Meeting.init(), Task.init()]);
  startMeetingReminderWorker();
  startTaskReminderWorker();
  startEmailRetryWorker();
  startProjectNotificationWorker();
  startServiceMonitor();

  app.listen(env.port, () => {
    console.log(`${env.appName} listening on port ${env.port}`);
  });
}

start().catch((error) => {
  console.error('Failed to start API', error);
  process.exit(1);
});
