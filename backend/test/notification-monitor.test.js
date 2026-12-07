import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { listReminderNotifications, monitorNotifications, retryFailedEmail } from '../src/controllers/notification.controller.js';
import { Notification } from '../src/models/notification.model.js';
import { User } from '../src/models/user.model.js';
import { AuditLog } from '../src/models/audit-log.model.js';
import { env } from '../src/config/env.js';
import { serviceHealth } from '../src/routes/notification.routes.js';
import { Project } from '../src/models/project.model.js';
import { Milestone } from '../src/models/milestone.model.js';
import { Meeting } from '../src/models/meeting.model.js';
import { Task } from '../src/models/task.model.js';

const originals = { find: Notification.find, count: Notification.countDocuments, aggregate: Notification.aggregate, findOne: Notification.findOne, update: Notification.findOneAndUpdate, exists: User.exists, audit: AuditLog.create, emailEnabled: env.email.enabled };
afterEach(() => { Notification.find = originals.find; Notification.countDocuments = originals.count; Notification.aggregate = originals.aggregate; Notification.findOne = originals.findOne; Notification.findOneAndUpdate = originals.update; User.exists = originals.exists; AuditLog.create = originals.audit; env.email.enabled = originals.emailEnabled; });
function response() { return { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } }; }
const id = '507f1f77bcf86cd799439011';

test('dashboard reminders are scoped to the signed-in user', async () => {
  let filter;
  Notification.find = (query) => { filter = query; return { select() { return this; }, sort() { return this; }, limit() { return this; }, lean: async () => [] }; };
  const result = response();
  await listReminderNotifications({ user: { _id: id } }, result);
  assert.equal(filter.user, id);
  assert.equal(filter.channel, 'in-app');
  assert.deepEqual(filter['metadata.type'].$in, ['task.deadline-reminder', 'meeting.reminder', 'meeting.manual-reminder']);
  assert.deepEqual(result.body.data, []);
});

test('service health restricts access and reports recorded email outcomes', async () => {
  const denied = response();
  await serviceHealth({ user: { role: 'admin' } }, denied);
  assert.equal(denied.statusCode, 403);
  const models = [Project, Milestone, Task, Meeting];
  const counts = models.map((model) => model.countDocuments);
  const findOne = Notification.findOne;
  const count = Notification.countDocuments;
  try {
    for (const model of models) model.countDocuments = () => ({ setOptions: async () => 0, then: (resolve) => resolve(0) });
    Notification.countDocuments = async () => 2;
    Notification.findOne = (filter) => ({ sort() { return this; }, select() { return this; }, lean: async () => filter.sentAt ? { sentAt: new Date('2026-01-01') } : { failedAt: new Date('2026-01-02'), failureCode: 'ETIMEDOUT' } });
    const result = response();
    await serviceHealth({ user: { role: 'superadmin' } }, result);
    assert.equal(result.body.data.email.failedCount, 2);
    assert.equal(result.body.data.email.failureCode, 'ETIMEDOUT');
    assert.equal(result.body.data.email.lastAcceptedAt.toISOString(), '2026-01-01T00:00:00.000Z');
  } finally {
    models.forEach((model, index) => { model.countDocuments = counts[index]; });
    Notification.findOne = findOne;
    Notification.countDocuments = count;
  }
});

test('monitor and retry deny admin and ordinary users', async () => {
  for (const role of ['admin', 'sales']) for (const action of [monitorNotifications, retryFailedEmail]) {
    const res = response();
    await action({ user: { role }, query: {}, params: { id } }, res);
    assert.equal(res.statusCode, 403);
  }
});

test('monitor rejects invalid filters before querying', async () => {
  const res = response();
  await monitorNotifications({ user: { role: 'superadmin' }, query: { channel: 'sms' } }, res);
  assert.equal(res.statusCode, 400);
});

test('monitor applies channel and status filters and paginates', async () => {
  let query;
  let skipped;
  Notification.find = (filter) => { query = filter; return { select() { return this; }, populate() { return this; }, sort() { return this; }, skip(value) { skipped = value; return this; }, limit() { return this; }, lean: async () => [] }; };
  Notification.countDocuments = async () => 30;
  Notification.aggregate = async () => [];
  const res = response();
  await monitorNotifications({ user: { role: 'superadmin' }, query: { channel: 'email', status: 'failed', page: '2' } }, res);
  assert.deepEqual(query, { channel: 'email', status: 'failed' });
  assert.equal(skipped, 25);
  assert.equal(res.body.data.total, 30);
});

test('monitor filters email type and safely escapes subject search', async () => {
  let query;
  Notification.find = (filter) => { query = filter; return { select() { return this; }, populate() { return this; }, sort() { return this; }, skip() { return this; }, limit() { return this; }, lean: async () => [] }; };
  Notification.countDocuments = async () => 0;
  Notification.aggregate = async () => [];
  const result = response();
  await monitorNotifications({ user: { role: 'superadmin' }, query: { channel: 'email', type: 'password-reset', search: 'test.*' } }, result);
  assert.equal(query['metadata.type'], 'auth.password-reset');
  assert.equal(query.title.$regex, 'test\\.\\*');
  const invalid = response();
  await monitorNotifications({ user: { role: 'superadmin' }, query: { type: 'unknown' } }, invalid);
  assert.equal(invalid.statusCode, 400);
});

test('password reset emails cannot be retried from the monitor', async () => {
  env.email.enabled = true;
  Notification.findOne = () => ({ select: async () => ({ _id: id, user: id, metadata: { type: 'auth.password-reset' } }) });
  const result = response();
  await retryFailedEmail({ user: { role: 'superadmin', _id: id }, params: { id } }, result);
  assert.equal(result.statusCode, 409);
});

test('retry requires configured SMTP', async () => {
  env.email.enabled = false;
  const res = response();
  await retryFailedEmail({ user: { role: 'superadmin', _id: id }, params: { id } }, res);
  assert.equal(res.statusCode, 503);
});

test('manual retry queues only a failed email for an active recipient', async () => {
  env.email.enabled = true;
  let updateFilter;
  let updateValues;
  Notification.findOne = () => ({ select: async () => ({ _id: id, user: id }) });
  User.exists = async () => true;
  AuditLog.create = async () => ({});
  Notification.findOneAndUpdate = async (filter, update) => { updateFilter = filter; updateValues = update; return { _id: id }; };
  const res = response();
  await retryFailedEmail({ user: { role: 'superadmin', _id: id }, params: { id } }, res);
  assert.deepEqual(updateFilter, { _id: id, channel: 'email', status: 'failed' });
  assert.equal(updateValues.$set.status, 'pending');
  assert.equal(updateValues.$set.deliveryAttempts, 0);
  assert.equal(res.body.data.message, 'Email queued for retry');
});

test('manual retry refuses inactive recipients and emails no longer failed', async () => {
  env.email.enabled = true;
  Notification.findOne = () => ({ select: async () => ({ _id: id, user: id }) });
  User.exists = async () => null;
  const inactive = response();
  await retryFailedEmail({ user: { role: 'superadmin', _id: id }, params: { id } }, inactive);
  assert.equal(inactive.statusCode, 409);
  Notification.findOne = () => ({ select: async () => null });
  const sent = response();
  await retryFailedEmail({ user: { role: 'superadmin', _id: id }, params: { id } }, sent);
  assert.equal(sent.statusCode, 409);
});
