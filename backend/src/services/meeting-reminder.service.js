import { Meeting } from '../models/meeting.model.js';
import { Project } from '../models/project.model.js';
import { registerWorker, runMonitoredWorker } from './service-monitor.service.js';

const ACTIVE_STATUSES = ['SCHEDULED', 'RESCHEDULED'];

export function currentReminderFilter(meetingId, metadata, now = new Date()) {
  return {
    _id: meetingId,
    status: { $in: ACTIVE_STATUSES },
    startAt: { $eq: metadata.expectedStartAt, $gte: now, ...(metadata.type !== 'meeting.manual-reminder' && { $lte: new Date(now.getTime() + 60 * 60 * 1000) }) },
    reminderVersion: metadata.reminderVersion || null,
  };
}

export async function processMeetingReminders(now = new Date()) {
  const reminderWindowEnd = new Date(now.getTime() + 60 * 60 * 1000);
  const meetings = await Meeting.find({
    status: { $in: ACTIVE_STATUSES },
    startAt: { $gte: now, $lte: reminderWindowEnd },
    reminderSentAt: { $exists: false },
  }).populate('organizer attendees', 'name email role');

  for (const meeting of meetings) {
    const project = meeting.project ? await Project.findOne({ _id: meeting.project, status: 'active' }).select('owner members viewers').lean() : null;
    const recipients = meeting.project ? (project ? [project.owner, ...project.members, ...project.viewers] : []) : [meeting.organizer, ...(meeting.attendees || [])];
    await Meeting.updateOne(
      { _id: meeting._id, status: { $in: ACTIVE_STATUSES }, startAt: meeting.startAt, reminderVersion: meeting.reminderVersion || null, reminderSentAt: { $exists: false } },
      { $set: { reminderSentAt: now }, $push: { notificationOutbox: {
        recipients: recipients.filter(Boolean).map((user) => user._id || user),
        title: 'Meeting reminder',
        body: `${meeting.title} starts at ${meeting.startAt.toISOString()}`,
        metadata: { type: 'meeting.reminder', meetingId: meeting._id, ...(meeting.project && { projectId: meeting.project }), expectedStartAt: meeting.startAt, reminderVersion: meeting.reminderVersion || null, fromName: 'Skydecor Meetings', fromRole: 'system' },
      } } },
    );
  }
}

export function startMeetingReminderWorker() {
  registerWorker('meeting reminders', 60_000);
  const run = () => runMonitoredWorker('meeting reminders', processMeetingReminders).catch(() => console.error('Meeting reminder worker failed'));
  run();
  // ponytail: in-process scanner is for one API instance; move this to a durable worker when the API is scaled.
  return setInterval(run, 60 * 1000);
}
