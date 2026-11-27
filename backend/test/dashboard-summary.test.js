import assert from 'node:assert/strict';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { getDashboardTaskSummary } from '../src/controllers/task.controller.js';
import { getMeetingDashboardSummary } from '../src/controllers/meeting.controller.js';
import { Task } from '../src/models/task.model.js';
import { Meeting } from '../src/models/meeting.model.js';
import { User } from '../src/models/user.model.js';

function response() {
  return { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}

test('task dashboard aggregates only visible non-archived tasks and paginates critical lists', async () => {
  const actor = new mongoose.Types.ObjectId();
  const originalFind = User.find;
  const originalAggregate = Task.aggregate;
  let pipeline;
  User.find = () => ({ select() { return this; }, limit: async () => [] });
  Task.aggregate = async (value) => {
    pipeline = value;
    return [{ assignees: [{ _id: actor, total: 1205, overdue: 1 }], statuses: [], priorityTasks: [], criticalTasks: [], myCriticalTasks: [], escalations: [], decisions: [], criticalCount: [{ total: 25 }], myCriticalCount: [{ total: 2 }], decisionCount: [] }];
  };
  try {
    const res = response();
    await getDashboardTaskSummary({ user: { _id: actor, role: 'manager', timezone: 'Asia/Kolkata' }, query: { month: '2026-11', page: '2' } }, res);
    assert.equal(pipeline[0].$match.archivedAt, null);
    assert.ok(pipeline[0].$match.$or.some((condition) => condition.assignee?.$in?.some((id) => String(id) === String(actor))));
    const facet = pipeline[2].$facet;
    assert.equal(facet.criticalTasks.find((stage) => stage.$skip).$skip, 20);
    assert.equal(facet.myCriticalTasks.find((stage) => stage.$skip).$skip, 20);
    assert.equal(facet.priorityTasks.find((stage) => stage.$limit).$limit, 8);
    assert.equal(res.body.data.assignees[0].total, 1205);
    assert.equal(res.body.data.criticalTotal, 25);
    assert.deepEqual(res.body.meta, { page: 2, limit: 20 });
    const invalid = response();
    await getDashboardTaskSummary({ user: { _id: actor, role: 'manager', timezone: 'UTC' }, query: { month: 'bad' } }, invalid);
    assert.equal(invalid.statusCode, 400);
  } finally { User.find = originalFind; Task.aggregate = originalAggregate; }
});

test('meeting dashboard counts future meetings within the existing personal visibility filter', async () => {
  const actor = new mongoose.Types.ObjectId();
  const originalAggregate = Meeting.aggregate;
  let pipeline;
  Meeting.aggregate = async (value) => {
    pipeline = value;
    return [{ upcoming: [{ title: 'Future' }], upcomingCount: [{ total: 3 }], participants: [] }];
  };
  try {
    const res = response();
    await getMeetingDashboardSummary({ user: { _id: actor, role: 'sales', timezone: 'UTC' } }, res);
    assert.equal(pipeline[0].$match.$and[0].project, null);
    assert.ok(pipeline[0].$match.$and[1].$or.some((condition) => String(condition.organizer) === String(actor)));
    assert.ok(pipeline[1].$facet.upcoming[0].$match.startAt.$gte instanceof Date);
    assert.equal(pipeline[1].$facet.upcoming.find((stage) => stage.$limit).$limit, 6);
    assert.equal(res.body.data.upcomingTotal, 3);
  } finally { Meeting.aggregate = originalAggregate; }
});
