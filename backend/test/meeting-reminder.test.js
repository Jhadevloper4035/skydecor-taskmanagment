import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Meeting } from '../src/models/meeting.model.js';
import { Project } from '../src/models/project.model.js';
import { currentReminderFilter, processMeetingReminders } from '../src/services/meeting-reminder.service.js';

test('reminder is queued once per current schedule and carries its version', async () => {
  const originalFind = Meeting.find;
  const originalUpdate = Meeting.updateOne;
  const now = new Date('2026-01-01T10:00:00Z');
  const startAt = new Date('2026-01-01T10:30:00Z');
  let update;
  Meeting.find = () => ({ populate: async () => [{ _id: 'meeting', title: 'Review', startAt, reminderVersion: 'version-2', organizer: { _id: 'owner' }, attendees: [] }] });
  Meeting.updateOne = async (filter, value) => { update = { filter, value }; };
  try {
    await processMeetingReminders(now);
    assert.equal(update.filter.reminderVersion, 'version-2');
    assert.deepEqual(update.filter.status.$in, ['SCHEDULED', 'RESCHEDULED']);
    assert.equal(update.filter.reminderSentAt.$exists, false);
    assert.equal(update.value.$push.notificationOutbox.metadata.reminderVersion, 'version-2');
    const filter = currentReminderFilter('meeting', update.value.$push.notificationOutbox.metadata, now);
    assert.equal(filter.reminderVersion, 'version-2');
    assert.equal(filter.startAt.$eq, startAt);
    assert.equal(filter.startAt.$gte, now);
    assert.equal(filter.startAt.$lte.toISOString(), '2026-01-01T11:00:00.000Z');
    assert.equal(currentReminderFilter('meeting', { expectedStartAt: startAt }, now).reminderVersion, null);
  } finally { Meeting.find = originalFind; Meeting.updateOne = originalUpdate; }
});

test('project reminders use current membership rather than original attendees', async () => {
  const originalFind = Meeting.find;
  const originalUpdate = Meeting.updateOne;
  const originalProject = Project.findOne;
  const startAt = new Date('2026-01-01T10:30:00Z');
  let recipients;
  Meeting.find = () => ({ populate: async () => [{ _id: 'meeting', project: 'project', title: 'Review', startAt, organizer: { _id: 'removed' }, attendees: [] }] });
  Project.findOne = () => ({ select: () => ({ lean: async () => ({ owner: 'owner', members: ['new-member'], viewers: [] }) }) });
  Meeting.updateOne = async (_, update) => { recipients = update.$push.notificationOutbox.recipients; };
  try {
    await processMeetingReminders(new Date('2026-01-01T10:00:00Z'));
    assert.deepEqual(recipients, ['owner', 'new-member']);
  } finally { Meeting.find = originalFind; Meeting.updateOne = originalUpdate; Project.findOne = originalProject; }
});


test('manual reminders remain valid before the one-hour automatic window', () => {
  const now = new Date('2026-01-01T10:00:00Z');
  const startAt = new Date('2026-01-02T10:00:00Z');
  const filter = currentReminderFilter('meeting', { type: 'meeting.manual-reminder', expectedStartAt: startAt, reminderVersion: 'v1' }, now);
  assert.equal(filter.startAt.$eq, startAt);
  assert.equal(filter.startAt.$gte, now);
  assert.equal(filter.startAt.$lte, undefined);
  assert.equal(filter.reminderVersion, 'v1');
  assert.deepEqual(filter.status.$in, ['SCHEDULED', 'RESCHEDULED']);
});
