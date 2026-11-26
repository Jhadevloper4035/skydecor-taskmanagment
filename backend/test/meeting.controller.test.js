import assert from 'node:assert/strict';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { createMeeting, listMeetings } from '../src/controllers/meeting.controller.js';
import { Meeting } from '../src/models/meeting.model.js';
import { User } from '../src/models/user.model.js';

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

test('an active user can schedule a future meeting without a lead', async () => {
  const userId = new mongoose.Types.ObjectId();
  const originalSave = Meeting.prototype.save;
  const originalPopulate = Meeting.prototype.populate;
  let saved;
  Meeting.prototype.save = async function save() { saved = this; };
  Meeting.prototype.populate = async function populate() { return this; };

  try {
    const res = response();
    await createMeeting({
      user: { _id: userId, role: 'sales', name: 'Aarav Singh', timezone: 'Asia/Kolkata' },
      body: {
        title: 'Dealer laminate review',
        externalAttendee: 'Kohli Interiors',
        startAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        durationMinutes: 45,
      },
    }, res);

    assert.equal(res.statusCode, 201);
    assert.equal(saved.status, 'SCHEDULED');
    assert.equal(saved.organizer.toString(), userId.toString());
    assert.equal(saved.externalAttendee, 'Kohli Interiors');
    assert.equal(saved.lead, undefined);
  } finally {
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
