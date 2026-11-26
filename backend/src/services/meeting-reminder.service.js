import { Meeting } from '../models/meeting.model.js';
import { notifyUsers } from './notification.service.js';

const ACTIVE_STATUSES = ['SCHEDULED', 'RESCHEDULED'];

export async function processMeetingReminders(now = new Date()) {
  const reminderWindowEnd = new Date(now.getTime() + 60 * 60 * 1000);
  const meetings = await Meeting.find({
    status: { $in: ACTIVE_STATUSES },
    startAt: { $gte: now, $lte: reminderWindowEnd },
    reminderSentAt: { $exists: false },
  }).populate('organizer attendees', 'name email role');

  for (const meeting of meetings) {
    const recipients = [meeting.organizer, ...(meeting.attendees || [])];
    await notifyUsers(recipients, {
      title: 'Meeting reminder',
      body: `${meeting.title} starts at ${meeting.startAt.toLocaleString()}`,
      metadata: {
        type: 'meeting.reminder',
        meetingId: meeting._id,
        fromName: 'Skydecor Meetings',
        fromRole: 'system',
      },
      idempotencyKey: `meeting-reminder:${meeting._id}`,
    });
    await Meeting.updateOne(
      { _id: meeting._id, reminderSentAt: { $exists: false } },
      { $set: { reminderSentAt: now } },
    );
  }
}

export function startMeetingReminderWorker() {
  const run = () => processMeetingReminders().catch((error) => console.error('Meeting reminder worker failed', error));
  run();
  // ponytail: in-process scanner is for one API instance; move this to a durable worker when the API is scaled.
  return setInterval(run, 60 * 1000);
}
