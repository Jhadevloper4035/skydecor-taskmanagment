import assert from 'node:assert/strict';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { listMeetings, rescheduleMeeting } from '../src/controllers/meeting.controller.js';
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
