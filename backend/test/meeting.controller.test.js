import assert from 'node:assert/strict';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { listMeetings, monitorMeetings, rescheduleMeeting, sendMeetingReminder } from '../src/controllers/meeting.controller.js';
import { Meeting } from '../src/models/meeting.model.js';
import { User } from '../src/models/user.model.js';
import { meetingRouter } from '../src/routes/meeting.routes.js';
import { projectRouter } from '../src/routes/project.routes.js';

function response() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

test('new meetings can only be scheduled through project routes', () => {
  const hasPost = (router, path) => router.stack.some((layer) => layer.route?.path === path && layer.route.methods.post);
  assert.equal(hasPost(meetingRouter, '/'), false);
  assert.equal(hasPost(meetingRouter, '/:id/follow-up'), false);
  assert.equal(hasPost(projectRouter, '/:id/meetings'), true);
});

test('each reschedule gives the reminder a new version even when returning to the same time', async () => {
  const owner = new mongoose.Types.ObjectId();
  const firstTime = new Date(Date.now() + 3600000);
  const meeting = new Meeting({ title: 'Review', organizer: owner, startAt: firstTime, reminderVersion: 'original', reminderSentAt: new Date(), history: [] });
  const originalFind = Meeting.findOne;
  const originalSave = Meeting.prototype.save;
  const originalPopulate = Meeting.prototype.populate;
  Meeting.findOne = async () => meeting;
  Meeting.prototype.save = async function save() { return this; };
  Meeting.prototype.populate = async function populate() { return this; };
  try {
    const request = { user: { _id: owner, role: 'sales' }, params: { id: String(meeting._id) } };
    await rescheduleMeeting({ ...request, body: { startAt: new Date(firstTime.getTime() + 60000).toISOString() } }, response());
    const nextVersion = meeting.reminderVersion;
    assert.notEqual(nextVersion, 'original');
    assert.equal(meeting.reminderSentAt, undefined);
    await rescheduleMeeting({ ...request, body: { startAt: firstTime.toISOString() } }, response());
    assert.notEqual(meeting.reminderVersion, nextVersion);
    assert.notEqual(meeting.reminderVersion, 'original');
  } finally {
    Meeting.findOne = originalFind;
    Meeting.prototype.save = originalSave;
    Meeting.prototype.populate = originalPopulate;
  }
});

test('a manager sees meetings across their direct team', async () => {
  const originalUserFind = User.find;
  const originalMeetingFind = Meeting.find;
  const managerId = new mongoose.Types.ObjectId();
  const teamLeadId = new mongoose.Types.ObjectId();
  const memberId = new mongoose.Types.ObjectId();
  let query;
  let calls = 0;

  User.find = () => {
    return {
      select() { return this; },
      limit() {
        calls += 1;
        return Promise.resolve(calls === 1 ? [{ _id: teamLeadId }] : [{ _id: memberId }]);
      },
    };
  };
  Meeting.find = (filter) => {
    query = filter;
    return { populate() { return this; }, sort() { return this; }, limit() { return Promise.resolve([]); } };
  };

  try {
    const res = response();
    await listMeetings({ user: { _id: managerId, role: 'manager' }, query: {} }, res);

    assert.equal(query.$and[0].project, null);
    assert.deepEqual(query.$and[1].$or, [
      { organizer: { $in: [managerId, teamLeadId, memberId] } },
      { attendees: { $in: [managerId, teamLeadId, memberId] } },
    ]);
    assert.deepEqual(res.body.data, []);
  } finally {
    User.find = originalUserFind;
    Meeting.find = originalMeetingFind;
  }
});


test('meeting monitor filters across all pages and remains restricted to administrators', async () => {
  const originalAggregate = Meeting.aggregate;
  let pipeline;
  Meeting.aggregate = async (value) => { pipeline = value; return [{ items: [], count: [{ total: 21 }] }]; };
  try {
    const denied = response();
    await monitorMeetings({ user: { role: 'manager' }, query: {} }, denied);
    assert.equal(denied.statusCode, 403);
    for (const role of ['admin', 'superadmin']) {
      const result = response();
      await monitorMeetings({ user: { role }, query: { page: '2', status: 'COMPLETED', type: 'online', participant: 'A.*', project: 'PR-1' } }, result);
      assert.equal(result.statusCode, 200);
      assert.deepEqual(pipeline[0].$match.$and, [{ status: 'COMPLETED' }, { meetingType: 'online' }]);
      const participantMatch = pipeline.find((stage) => stage.$match?.$or?.some((entry) => entry['attendees.name']));
      assert.equal(participantMatch.$match.$or[1]['attendees.name'].$regex, 'A\\.\\*');
      assert.ok(pipeline.some((stage) => stage.$match?.$or?.some((entry) => entry['project.code'])));
      assert.equal(pipeline.at(-1).$facet.items[0].$skip, 20);
      assert.equal(result.body.meta.total, 21);
    }
    const invalid = response();
    await monitorMeetings({ user: { role: 'admin' }, query: { status: { $ne: 'CANCELLED' } } }, invalid);
    assert.equal(invalid.statusCode, 400);
  } finally { Meeting.aggregate = originalAggregate; }
});

test('manual reminders queue only participants of the unchanged upcoming meeting', async () => {
  const originalFind = Meeting.findOne;
  const originalUpdate = Meeting.updateOne;
  const meetingId = new mongoose.Types.ObjectId();
  const organizer = new mongoose.Types.ObjectId();
  const attendee = new mongoose.Types.ObjectId();
  const startAt = new Date(Date.now() + 86400000);
  const meeting = { _id: meetingId, title: 'Planning', organizer, attendees: [attendee, organizer], startAt, reminderVersion: 'v1' };
  let update;
  Meeting.findOne = () => ({ select() { return this; }, lean: async () => meeting });
  Meeting.updateOne = async (filter, value) => { update = { filter, value }; return { matchedCount: 1 }; };
  try {
    const denied = response();
    await sendMeetingReminder({ user: { role: 'manager' }, params: { id: String(meetingId) } }, denied);
    assert.equal(denied.statusCode, 403);
    for (const role of ['admin', 'superadmin']) {
      const result = response();
      await sendMeetingReminder({ user: { _id: organizer, role }, params: { id: String(meetingId) } }, result);
      assert.equal(result.statusCode, 202);
      assert.deepEqual(update.value.$push.notificationOutbox.recipients, [String(organizer), String(attendee)]);
      assert.equal(update.filter.reminderVersion, 'v1');
      assert.equal(update.filter.startAt.$eq, startAt);
      assert.equal(update.value.$push.notificationOutbox.metadata.type, 'meeting.manual-reminder');
    }
    Meeting.updateOne = async () => ({ matchedCount: 0 });
    const changed = response();
    await sendMeetingReminder({ user: { _id: organizer, role: 'admin' }, params: { id: String(meetingId) } }, changed);
    assert.equal(changed.statusCode, 409);
    Meeting.findOne = () => ({ select() { return this; }, lean: async () => null });
    const past = response();
    await sendMeetingReminder({ user: { _id: organizer, role: 'admin' }, params: { id: String(meetingId) } }, past);
    assert.equal(past.statusCode, 409);
  } finally { Meeting.findOne = originalFind; Meeting.updateOne = originalUpdate; }
});
