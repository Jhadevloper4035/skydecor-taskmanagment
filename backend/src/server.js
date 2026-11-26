import { app } from './app.js';
import { connectDatabase } from './config/db.js';
import { env } from './config/env.js';
import { startMeetingReminderWorker } from './services/meeting-reminder.service.js';
import { startEmailRetryWorker } from './services/notification.service.js';

async function start() {
  await connectDatabase();
  startMeetingReminderWorker();
  startEmailRetryWorker();

  app.listen(env.port, () => {
    console.log(`${env.appName} listening on port ${env.port}`);
  });
}

start().catch((error) => {
  console.error('Failed to start API', error);
  process.exit(1);
});
