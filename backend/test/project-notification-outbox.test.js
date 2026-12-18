import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import mongoose from 'mongoose';
import { Notification } from '../src/models/notification.model.js';
import { Project } from '../src/models/project.model.js';
import { User } from '../src/models/user.model.js';
import { Milestone } from '../src/models/milestone.model.js';
import { Task } from '../src/models/task.model.js';
import { Meeting } from '../src/models/meeting.model.js';
import { AuditLog } from '../src/models/audit-log.model.js';
import { createMilestone } from '../src/controllers/project.controller.js';
import { processOtherNotifications, processProjectNotifications } from '../src/services/project-notification-outbox.service.js';

const originals = { projectFind: Project.find, projectUpdate: Project.updateOne, userFind: User.find, notificationUpdate: Notification.updateOne, notificationFindAndUpdate: Notification.findOneAndUpdate };
afterEach(() => {
  Project.find = originals.projectFind;
  Project.updateOne = originals.projectUpdate;
  User.find = originals.userFind;
  Notification.updateOne = originals.notificationUpdate;
  Notification.findOneAndUpdate = originals.notificationFindAndUpdate;
});

test('a created milestone event reaches in-app and email delivery queues', async () => {
  const models = [Milestone, Task, Meeting];
  const originalMethods = models.map((model) => ({ find: model.find, updateOne: model.updateOne }));
  const originalProjectFindOne = Project.findOne;
  const originalCreate = Milestone.create;
  const originalAudit = AuditLog.create;
  const owner = new mongoose.Types.ObjectId();
  const actor = new mongoose.Types.ObjectId();
  const viewer = new mongoose.Types.ObjectId();
  const project = { _id: new mongoose.Types.ObjectId(), name: 'Project', owner, members: [actor], viewers: [viewer] };
  const deliveries = [];
  let saved;
  let removed = false;
  try {
    Project.findOne = async () => project;
    Milestone.create = async (data) => { saved = new Milestone(data); saved.populate = async () => saved; return saved; };
    AuditLog.create = async () => ({});
    const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
    await createMilestone({ user: { _id: actor, role: 'manager', name: 'Member' }, body: { name: 'Design', project: String(project._id) } }, res);
    assert.equal(res.statusCode, 201);
    for (const model of models) {
      model.find = () => ({ setOptions() { return this; }, select() { return this; }, limit() { return this; }, lean: async () => model === Milestone && !removed ? [{ _id: saved._id, notificationOutbox: saved.notificationOutbox.map((item) => item.toObject()) }] : [] });
      model.updateOne = async (_filter, update) => { assert.equal(String(update.$pull.notificationOutbox._id), String(saved.notificationOutbox[0]._id)); removed = true; };
    }
    User.find = () => ({ select: async () => [{ _id: owner, email: 'owner@example.com' }, { _id: viewer, email: 'viewer@example.com' }] });
    Notification.updateOne = async (_filter, update) => { deliveries.push(update.$setOnInsert); };
    Notification.findOneAndUpdate = async (_filter, update) => { deliveries.push(update.$setOnInsert); return update.$setOnInsert; };
    await processOtherNotifications();
    assert.equal(removed, true);
    assert.equal(deliveries.length, 4);
    assert.deepEqual(new Set(deliveries.map((item) => `${item.channel}:${item.user}`)), new Set([`in-app:${owner}`, `in-app:${viewer}`, `email:${owner}`, `email:${viewer}`]));
    assert.ok(deliveries.every((item) => item.metadata.type === 'milestone.created' && String(item.metadata.milestoneId) === String(saved._id)));
  } finally {
    models.forEach((model, index) => { model.find = originalMethods[index].find; model.updateOne = originalMethods[index].updateOne; });
    Project.findOne = originalProjectFindOne;
    Milestone.create = originalCreate;
    AuditLog.create = originalAudit;
  }
});

test('project event remains pending after a queue failure and retries with the same delivery keys', async () => {
  const event = { _id: 'event-1', recipients: ['user-1'], title: 'Project updated', body: 'Open the project', metadata: { type: 'project.updated' } };
  let pending = true;
  let failEmail = true;
  const inAppKeys = [];
  const emailKeys = [];
  Project.find = () => ({ select() { return this; }, limit() { return this; }, lean: async () => pending ? [{ _id: 'project-1', status: 'active', owner: 'user-1', members: [], viewers: [], notificationOutbox: [event] }] : [] });
  Project.updateOne = async (_filter, update) => { assert.equal(update.$pull.notificationOutbox._id, 'event-1'); pending = false; };
  User.find = () => ({ select: async () => [{ _id: 'user-1', email: 'person@example.com' }] });
  Notification.updateOne = async (filter) => { inAppKeys.push(filter.idempotencyKey); };
  Notification.findOneAndUpdate = async (filter) => {
    emailKeys.push(filter.idempotencyKey);
    if (failEmail) throw new Error('Database temporarily unavailable');
    return { status: 'pending' };
  };

  await assert.rejects(processProjectNotifications(), /could not all be queued/);
  assert.equal(pending, true);
  failEmail = false;
  await processProjectNotifications();
  assert.equal(pending, false);
  assert.deepEqual(inAppKeys, ['project-event:event-1:in-app:user-1', 'project-event:event-1:in-app:user-1']);
  assert.deepEqual(emailKeys, ['project-event:event-1:email:user-1', 'project-event:event-1:email:user-1']);
});

test('project events exclude people removed before the event is processed', async () => {
  const event = { _id: 'event-2', recipients: ['owner', 'removed'], title: 'Project updated', body: 'Open project', metadata: { type: 'project.updated' } };
  const recipients = [];
  Project.find = () => ({ select() { return this; }, limit() { return this; }, lean: async () => [{ _id: 'project-1', status: 'active', owner: 'owner', members: [], viewers: [], notificationOutbox: [event] }] });
  Project.updateOne = async () => ({});
  User.find = () => ({ select: async () => [] });
  Notification.updateOne = async (filter) => { recipients.push(filter.user); };

  await processProjectNotifications();
  assert.deepEqual(recipients, ['owner']);
});

test('task outbox queues only recipients who can still see the task', async () => {
  const models = [Milestone, Task, Meeting];
  const originalMethods = models.map((model) => ({ find: model.find, updateOne: model.updateOne }));
  const originalExists = Task.exists;
  const taskId = '507f1f77bcf86cd799439011';
  const event = { _id: 'event', recipients: ['allowed', 'removed'], title: 'Private', metadata: { type: 'task.updated', taskId } };
  const queued = [];
  try {
    for (const model of models) {
      model.find = () => ({ setOptions() { return this; }, select() { return this; }, limit() { return this; }, lean: async () => model === Task ? [{ _id: taskId, notificationOutbox: [event] }] : [] });
      model.updateOne = async () => ({});
    }
    User.find = (filter) => filter.$or
      ? { select() { return this; }, limit: async () => [] }
      : { select: async () => [{ _id: 'allowed', role: 'admin', status: 'active' }, { _id: 'removed', role: 'sales', status: 'active' }] };
    Task.exists = async (filter) => filter.$or ? null : { _id: taskId };
    Notification.updateOne = async (filter) => { queued.push(filter.user); };
    await processOtherNotifications();
    assert.deepEqual(queued, ['allowed']);
  } finally {
    Task.exists = originalExists;
    models.forEach((model, index) => { model.find = originalMethods[index].find; model.updateOne = originalMethods[index].updateOne; });
  }
});

test('milestone and task events queue each recipient once per channel and survive a partial failure', async () => {
  const taskExists = Task.exists;
  const models = [Milestone, Task, Meeting];
  const originalMethods = models.map((model) => ({ find: model.find, updateOne: model.updateOne }));
  const events = [
    { model: Milestone, _id: 'milestone-1', event: { _id: 'milestone-event', recipients: ['owner', 'viewer'], title: 'Milestone added', body: 'A milestone was added', metadata: { type: 'milestone.created', projectId: 'project-1', milestoneId: 'milestone-1' } } },
    { model: Task, _id: '507f1f77bcf86cd799439011', event: { _id: 'task-event', recipients: ['owner', 'viewer'], title: 'Task status changed', body: 'Task is in progress', metadata: { type: 'task.status', taskId: '507f1f77bcf86cd799439011', status: 'In Progress' } } },
  ];
  const pending = new Set(events.map(({ event }) => event._id));
  const deliveries = new Map();
  let failOnce = true;
  try {
    for (const model of models) {
      model.find = () => ({ setOptions() { return this; }, select() { return this; }, limit() { return this; }, lean: async () => events.filter((item) => item.model === model && pending.has(item.event._id)).map((item) => ({ _id: item._id, notificationOutbox: [item.event] })) });
      model.updateOne = async (_filter, update) => { pending.delete(update.$pull.notificationOutbox._id); };
    }
    User.find = () => ({ select: async () => [{ _id: 'owner', email: 'owner@example.com', role: 'admin', status: 'active' }, { _id: 'viewer', email: 'viewer@example.com', role: 'admin', status: 'active' }] });
    Task.exists = async () => true;
    Notification.updateOne = async (filter, update) => { if (!deliveries.has(filter.idempotencyKey)) deliveries.set(filter.idempotencyKey, update.$setOnInsert); };
    Notification.findOneAndUpdate = async (filter, update) => {
      if (failOnce && filter.idempotencyKey === 'Milestone-event:milestone-event:email:viewer') { failOnce = false; throw new Error('Temporary failure'); }
      if (!deliveries.has(filter.idempotencyKey)) deliveries.set(filter.idempotencyKey, update.$setOnInsert);
      return deliveries.get(filter.idempotencyKey);
    };

    await assert.rejects(processOtherNotifications(), /could not all be queued/);
    assert.deepEqual([...pending], ['milestone-event']);
    await processOtherNotifications();
    assert.equal(pending.size, 0);
    assert.equal(deliveries.size, 8);
    for (const { model, event } of events) {
      for (const user of event.recipients) {
        for (const channel of ['in-app', 'email']) {
          const delivery = deliveries.get(`${model.modelName}-event:${event._id}:${channel}:${user}`);
          assert.equal(delivery.user, user);
          assert.equal(delivery.channel, channel);
          assert.equal(delivery.title, event.title);
          assert.deepEqual(delivery.metadata, event.metadata);
          assert.equal(delivery.status, channel === 'email' ? 'pending' : 'sent');
        }
      }
    }
  } finally {
    Task.exists = taskExists;
    models.forEach((model, index) => { model.find = originalMethods[index].find; model.updateOne = originalMethods[index].updateOne; });
  }
});

test('a project change and its queued event use one atomic document update', () => {
  const project = Project.hydrate({ name: 'Old', notificationOutbox: [] });
  project.name = 'Updated';
  project.notificationOutbox.push({ title: 'Project updated', recipients: [] });
  const update = project.$getChanges();
  assert.equal(update.$set.name, 'Updated');
  assert.equal(update.$push.notificationOutbox.$each[0].title, 'Project updated');
  assert.equal(project.toJSON().notificationOutbox, undefined);
});

test('reminder queue discards stale schedules and uses a distinct key for each current version', async () => {
  const models = [Milestone, Task, Meeting];
  const finds = models.map((model) => model.find);
  const exists = Meeting.exists;
  const update = Meeting.updateOne;
  const startAt = new Date(Date.now() + 30 * 60 * 1000);
  const keys = [];
  const removed = [];
  let version = 'old';
  try {
    for (const model of models) model.find = () => ({ setOptions() { return this; }, select() { return this; }, limit() { return this; }, lean: async () => model === Meeting ? [{ _id: 'meeting', notificationOutbox: [{ _id: version, recipients: ['user'], title: 'Reminder', metadata: { type: 'meeting.reminder', expectedStartAt: startAt, reminderVersion: version } }] }] : [] });
    Meeting.exists = async (filter) => filter.reminderVersion === 'old' ? null : { _id: 'meeting' };
    Meeting.updateOne = async (_filter, change) => { removed.push(change.$pull.notificationOutbox._id); };
    Notification.updateOne = async (filter) => { keys.push(filter.idempotencyKey); };
    User.find = () => ({ select: async () => [] });
    await processOtherNotifications();
    version = 'new';
    await processOtherNotifications();
    version = 'newer';
    await processOtherNotifications();
    assert.deepEqual(removed, ['old', 'new', 'newer']);
    assert.deepEqual(keys, ['meeting-reminder:meeting:new:in-app:user', 'meeting-reminder:meeting:newer:in-app:user']);
  } finally {
    models.forEach((model, index) => { model.find = finds[index]; });
    Meeting.exists = exists;
    Meeting.updateOne = update;
  }
});

test('project meeting event only queues delivery for current project members', async () => {
  const models = [Milestone, Task, Meeting];
  const finds = models.map((model) => model.find);
  const projectFindOne = Project.findOne;
  const update = Meeting.updateOne;
  const keys = [];
  try {
    for (const model of models) model.find = () => ({ setOptions() { return this; }, select() { return this; }, limit() { return this; }, lean: async () => model === Meeting ? [{ _id: 'meeting', notificationOutbox: [{ _id: 'event', recipients: ['owner', 'removed'], title: 'Meeting', body: 'Open project', emailBody: 'Meet link', metadata: { type: 'project.meeting.scheduled', projectId: 'project' } }] }] : [] });
    Project.findOne = () => ({ select() { return this; }, lean: async () => ({ owner: 'owner', members: [], viewers: [] }) });
    Meeting.updateOne = async () => ({});
    Notification.updateOne = async (filter) => { keys.push(filter.user); };
    User.find = () => ({ select: async () => [] });
    await processOtherNotifications();
    assert.deepEqual(keys, ['owner']);
  } finally {
    models.forEach((model, index) => { model.find = finds[index]; });
    Project.findOne = projectFindOne;
    Meeting.updateOne = update;
  }
});

test('task reminders discard stale assignments and keep stable keys for retry', async () => {
  const taskId = '507f1f77bcf86cd799439011';
  const models = [Milestone, Task, Meeting];
  const finds = models.map((model) => model.find);
  const taskExists = Task.exists;
  const userExists = User.exists;
  const update = Task.updateOne;
  const keys = [];
  let eligible = false;
  const event = { _id: 'event', recipients: ['user'], title: 'Reminder', body: 'Submit work', metadata: { type: 'task.deadline-reminder', taskId, assigneeId: 'user', expectedDueAt: new Date(Date.now() + 3600000), reminderWindow: 'hour' } };
  try {
    for (const model of models) model.find = () => ({ setOptions() { return this; }, select() { return this; }, limit() { return this; }, lean: async () => model === Task ? [{ _id: taskId, notificationOutbox: [event] }] : [] });
    Task.exists = async () => eligible;
    User.exists = async () => true;
    Task.updateOne = async () => ({});
    Notification.updateOne = async (filter) => { keys.push(filter.idempotencyKey); };
    User.find = () => ({ select: async () => [{ _id: 'user', role: 'admin', status: 'active' }] });
    await processOtherNotifications();
    assert.deepEqual(keys, []);
    eligible = true;
    await processOtherNotifications();
    await processOtherNotifications();
    assert.deepEqual(keys, [`task-reminder:${taskId}:user:hour:in-app:user`, `task-reminder:${taskId}:user:hour:in-app:user`]);
  } finally {
    models.forEach((model, index) => { model.find = finds[index]; });
    Task.exists = taskExists;
    User.exists = userExists;
    Task.updateOne = update;
  }
});

test('manual meeting reminders omit removed participants and discard changed schedules', async () => {
  const models = [Milestone, Task, Meeting];
  const finds = models.map((model) => model.find);
  const meetingFindOne = Meeting.findOne;
  const meetingExists = Meeting.exists;
  const projectFindOne = Project.findOne;
  const meetingUpdate = Meeting.updateOne;
  const recipients = [];
  let current = true;
  const event = { _id: 'manual-event', recipients: ['owner', 'removed', 'former-member'], title: 'Reminder', metadata: { type: 'meeting.manual-reminder', projectId: 'project', expectedStartAt: new Date(Date.now() + 86400000), reminderVersion: 'v1' } };
  try {
    for (const model of models) model.find = () => ({ setOptions() { return this; }, select() { return this; }, limit() { return this; }, lean: async () => model === Meeting ? [{ _id: 'meeting', notificationOutbox: [event] }] : [] });
    Meeting.findOne = () => ({ select() { return this; }, lean: async () => current ? { organizer: 'owner', attendees: ['former-member'] } : null });
    Meeting.exists = async () => current;
    Project.findOne = () => ({ select() { return this; }, lean: async () => ({ owner: 'owner', members: [], viewers: [] }) });
    Meeting.updateOne = async () => ({});
    Notification.updateOne = async (filter) => { recipients.push(filter.user); };
    User.find = () => ({ select: async () => [] });
    await processOtherNotifications();
    assert.deepEqual(recipients, ['owner']);
    current = false;
    await processOtherNotifications();
    assert.deepEqual(recipients, ['owner']);
  } finally {
    models.forEach((model, index) => { model.find = finds[index]; });
    Meeting.findOne = meetingFindOne;
    Meeting.exists = meetingExists;
    Project.findOne = projectFindOne;
    Meeting.updateOne = meetingUpdate;
  }
});
