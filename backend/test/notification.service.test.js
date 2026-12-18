import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import mongoose from 'mongoose';
import { existsSync } from 'node:fs';
import { Notification } from '../src/models/notification.model.js';
import { User } from '../src/models/user.model.js';
import { Project } from '../src/models/project.model.js';
import { Task } from '../src/models/task.model.js';
import { buildWelcomeEmail, queueNotificationDeliveries, retryEmailNotifications, sendEmailNotifications, sendPasswordResetOtp } from '../src/services/notification.service.js';
import { buildNotificationEmail } from '../src/services/welcome-email.template.js';

const originalUserFind = User.find;
const originalNotificationFind = Notification.find;
const originalNotificationCreate = Notification.create;
const originalNotificationFindOneAndUpdate = Notification.findOneAndUpdate;
const originalNotificationUpdateOne = Notification.updateOne;
const originalNotificationUpdateMany = Notification.updateMany;
const originalConnectionReadyState = mongoose.connection.readyState;
const originalTaskExists = Task.exists;

afterEach(() => {
  User.find = originalUserFind;
  Notification.find = originalNotificationFind;
  Notification.create = originalNotificationCreate;
  Notification.findOneAndUpdate = originalNotificationFindOneAndUpdate;
  Notification.updateOne = originalNotificationUpdateOne;
  Notification.updateMany = originalNotificationUpdateMany;
  mongoose.connection.readyState = originalConnectionReadyState;
  Task.exists = originalTaskExists;
});

test('email notification records a successful SMTP delivery for an active user', async () => {
  const calls = [];
  let update;
  let message;
  User.find = (query) => {
    assert.deepEqual(query, { _id: { $in: ['user-1'] }, status: 'active' });
    return { select: async () => [{ _id: 'user-1', email: 'person@example.com', role: 'admin', status: 'active' }] };
  };
  Task.exists = async () => ({ _id: '507f1f77bcf86cd799439011' });
  Notification.findOneAndUpdate = async (...args) => {
    calls.push(args);
    return calls.length === 1
      ? { _id: 'email-notification-1', status: 'pending' }
      : { _id: 'email-notification-1', title: 'Task updated', body: 'A task changed. <script>alert(1)</script>', metadata: { type: 'task.updated', taskId: '507f1f77bcf86cd799439011' }, status: 'processing', deliveryAttempts: 1 };
  };
  Notification.updateOne = async (filter, document) => { update = { filter, document }; };

  await sendEmailNotifications(
    ['user-1'],
    { title: 'Task updated', body: 'A task changed.', metadata: { type: 'task.updated' }, idempotencyKey: 'task-1:update' },
    { sendMail: async (value) => { message = value; } },
  );

  assert.equal(calls[0][1].$setOnInsert.channel, 'email');
  assert.equal(calls[0][1].$setOnInsert.idempotencyKey, 'task-1:update:email:user-1');
  assert.equal(message.to, 'person@example.com');
  assert.equal(message.subject, 'Task updated');
  assert.match(message.text, /A task changed\./);
  assert.match(message.html, /Task notification/);
  assert.match(message.html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(message.html, /<script>/);
  assert.match(message.html, /\/tasks\/507f1f77bcf86cd799439011/);
  assert.equal(message.attachments[0].cid, 'skydecor-welcome-logo');
  assert.ok(existsSync(message.attachments[0].path));
  assert.equal(update.filter.status, 'processing');
  assert.equal(update.document.$set.status, 'sent');
});

test('pending task email is cancelled when the recipient no longer has access', async () => {
  const taskId = '507f1f77bcf86cd799439011';
  let sent = false;
  let update;
  User.find = () => ({ select: async () => [{ _id: 'user-1', email: 'person@example.com', status: 'active', role: 'admin' }] });
  Task.exists = async () => null;
  Notification.findOneAndUpdate = async (_filter, change) => change.$setOnInsert
    ? { _id: 'email-1', status: 'pending' }
    : { _id: 'email-1', status: 'processing', metadata: { type: 'task.updated', taskId } };
  Notification.updateOne = async (_filter, change) => { update = change; };
  await sendEmailNotifications(['user-1'], { title: 'Private', metadata: { type: 'task.updated', taskId }, idempotencyKey: 'task-event' }, { sendMail: async () => { sent = true; } });
  assert.equal(sent, false);
  assert.equal(update.$set.status, 'cancelled');
});

test('project meeting email keeps invitation details and embeds the logo', async () => {
  const originalExists = Project.exists;
  let message;
  mongoose.connection.readyState = 1;
  Notification.updateMany = async () => ({});
  Notification.find = () => ({ sort() { return this; }, limit() { return this; }, lean: async () => [{ _id: 'delivery', user: 'user' }] });
  User.find = () => ({ select: async () => [{ _id: 'user', email: 'person@example.com' }] });
  Notification.findOneAndUpdate = async () => ({ _id: 'delivery', title: 'Project meeting scheduled', body: 'Review <plans>\nTime (UTC): 2026-12-01T10:00:00.000Z\nGoogle Meet: https://meet.google.com/abc-defg-hij', metadata: { type: 'project.meeting.scheduled', projectId: '507f1f77bcf86cd799439011' }, deliveryAttempts: 1 });
  Notification.updateOne = async () => ({});
  Project.exists = async () => true;
  try {
    await retryEmailNotifications({ sendMail: async (value) => { message = value; } });
    assert.match(message.html, /Meeting notification/);
    assert.match(message.html, /Review &lt;plans&gt;/);
    assert.match(message.html, /href="https:\/\/meet.google.com\/abc-defg-hij"/);
    assert.match(message.html, /\/projects\/507f1f77bcf86cd799439011/);
    assert.match(message.text, /Time \(UTC\): 2026-12-01/);
    assert.equal(message.attachments[0].cid, 'skydecor-welcome-logo');
  } finally { Project.exists = originalExists; }
});

test('notification email escapes content and never links a forged meeting host', () => {
  const email = buildNotificationEmail({ title: '<img src=x>', body: 'Google Meet: https://meet.google.com.evil.example/abc\n<script>alert(1)</script>', category: 'meeting', actionUrl: 'https://example.com/notifications', actionLabel: 'View update' });
  assert.match(email.html, /&lt;img src=x&gt;/);
  assert.match(email.html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(email.html, /href="https:\/\/meet\.google\.com\.evil\.example/);
});

test('project meeting email is cancelled when the recipient no longer has project access', async () => {
  const originalExists = Project.exists;
  let sent = false;
  let update;
  mongoose.connection.readyState = 1;
  Notification.updateMany = async () => ({});
  Notification.find = () => ({ sort() { return this; }, limit() { return this; }, lean: async () => [{ _id: 'delivery', user: 'removed' }] });
  User.find = () => ({ select: async () => [{ _id: 'removed', email: 'person@example.com' }] });
  Notification.findOneAndUpdate = async () => ({ _id: 'delivery', metadata: { type: 'project.meeting.scheduled', projectId: 'project' }, deliveryAttempts: 1 });
  Notification.updateOne = async (_filter, value) => { update = value; };
  Project.exists = async (filter) => { assert.equal(filter.$or[0].owner, 'removed'); return null; };
  try {
    await retryEmailNotifications({ sendMail: async () => { sent = true; } });
    assert.equal(sent, false);
    assert.equal(update.$set.status, 'cancelled');
  } finally { Project.exists = originalExists; }
});

test('task reminder email is cancelled if the task is no longer eligible', async () => {
  const originalExists = Task.exists;
  let update;
  let sent = false;
  mongoose.connection.readyState = 1;
  Notification.updateMany = async () => ({});
  Notification.find = () => ({ sort() { return this; }, limit() { return this; }, lean: async () => [{ _id: 'delivery', user: 'user' }] });
  User.find = () => ({ select: async () => [{ _id: 'user', email: 'person@example.com' }] });
  Notification.findOneAndUpdate = async () => ({ _id: 'delivery', metadata: { type: 'task.deadline-reminder', taskId: 'task', assigneeId: 'user', expectedDueAt: new Date(Date.now() + 60000) }, deliveryAttempts: 1 });
  Notification.updateOne = async (_filter, value) => { update = value; };
  Task.exists = async (filter) => { assert.deepEqual(filter.status.$nin, ['Review', 'Done']); return null; };
  try {
    await retryEmailNotifications({ sendMail: async () => { sent = true; } });
    assert.equal(sent, false);
    assert.equal(update.$set.status, 'cancelled');
  } finally { Task.exists = originalExists; }
});

test('project meeting invitation link is kept in the email delivery, not the in-app notification', async () => {
  let inApp;
  let email;
  Notification.updateOne = async (_filter, update) => { inApp = update.$setOnInsert; };
  User.find = () => ({ select: async () => [{ _id: 'user', email: 'person@example.com' }] });
  Notification.findOneAndUpdate = async (_filter, update) => { email = update.$setOnInsert; return email; };
  await queueNotificationDeliveries(['user'], { title: 'Meeting', body: 'Open project', emailBody: 'https://meet.google.com/abc-defg-hij', metadata: { type: 'project.meeting.scheduled' }, idempotencyKey: 'event' });
  assert.equal(inApp.body, 'Open project');
  assert.match(email.body, /meet\.google\.com/);
});

test('welcome email includes account details without exposing a password', () => {
  const email = buildWelcomeEmail({
    name: 'Asha <Khan>',
    email: 'asha@example.com',
    role: 'team-lead',
    phone: '12345',
    designation: 'Lead <Sales>',
    department: 'Sales <North>',
    timezone: 'Asia/Kolkata',
    reportingPerson: { name: 'Rohan Mehta', email: 'rohan@example.com', role: 'manager' },
    passwordSetupUrl: 'https://portal.skydecor.test/auth/reset-pass?email=asha%40example.com',
  });

  assert.match(email.html, /Asha &lt;Khan&gt;/);
  assert.match(email.html, /Rohan Mehta \(Manager\)/);
  assert.match(email.html, /Lead &lt;Sales&gt;/);
  assert.match(email.html, /Sales &lt;North&gt;/);
  assert.match(email.html, /12345/);
  assert.match(email.html, /Asia\/Kolkata/);
  assert.match(email.html, /Set or change password/);
  assert.match(email.html, /src="cid:skydecor-welcome-logo"/);
  assert.equal(email.attachments[0].cid, 'skydecor-welcome-logo');
  assert.ok(existsSync(email.attachments[0].path));
  assert.match(email.text, /Your password is never sent by email/);
  assert.doesNotMatch(email.html, /secret-password/);
});

test('welcome email delivery includes its embedded logo attachment', async () => {
  let message;
  mongoose.connection.readyState = 1;
  Notification.updateMany = async () => ({ modifiedCount: 0 });
  Notification.find = () => ({ sort() { return this; }, limit() { return this; }, lean: async () => [{ _id: 'delivery-1', user: 'user-1' }] });
  User.find = () => ({ select: async () => [{ _id: 'user-1', email: 'person@example.com' }] });
  Notification.findOneAndUpdate = async () => ({ _id: 'delivery-1', title: 'Welcome', metadata: { template: 'welcome', name: 'Person', role: 'sales' }, deliveryAttempts: 1 });
  Notification.updateOne = async () => ({});
  await retryEmailNotifications({ sendMail: async (value) => { message = value; } });
  assert.equal(message.attachments[0].cid, 'skydecor-welcome-logo');
  assert.ok(existsSync(message.attachments[0].path));
  assert.match(message.html, /cid:skydecor-welcome-logo/);
});

test('password reset email includes a selectable code and embedded logo', async () => {
  let message;
  const sent = await sendPasswordResetOtp('person@example.com', '123456', { sendMail: async (value) => { message = value; } });
  assert.equal(sent, true);
  assert.match(message.text, /123456/);
  assert.match(message.html, />123456<\/span>/);
  assert.match(message.html, /src="cid:skydecor-welcome-logo"/);
  assert.equal(message.attachments[0].cid, 'skydecor-welcome-logo');
  assert.ok(existsSync(message.attachments[0].path));
  assert.match(message.html, /10 minutes/);
});

test('password reset email reports SMTP failure', async () => {
  assert.equal(await sendPasswordResetOtp('person@example.com', '123456', { sendMail: async () => { throw new Error('SMTP failed'); } }), false);
});

test('password reset outcomes are recorded without the code or email body', async () => {
  const records = [];
  Notification.create = async (record) => { records.push(record); };
  assert.equal(await sendPasswordResetOtp('person@example.com', '123456', { sendMail: async () => {} }, 'user-1'), true);
  assert.equal(await sendPasswordResetOtp('person@example.com', '654321', { sendMail: async () => { throw new Error('SMTP failed'); } }, 'user-1'), false);
  assert.deepEqual(records.map((record) => record.status), ['sent', 'failed']);
  assert.equal(records[1].deliveryAttempts, 1);
  assert.equal(records[1].failureCode, 'SMTP_SEND_FAILED');
  assert.equal(records[0].recipientEmail, 'person@example.com');
  assert.doesNotMatch(JSON.stringify(records), /123456|654321/);
});

test('automatic email retries exclude password reset codes', async () => {
  mongoose.connection.readyState = 1;
  Notification.updateMany = async () => ({});
  let query;
  Notification.find = (filter) => { query = filter; return { sort() { return this; }, limit() { return this; }, lean: async () => [] }; };
  await retryEmailNotifications({ sendMail: async () => {} });
  assert.deepEqual(query['metadata.type'], { $ne: 'auth.password-reset' });
});

test('failed SMTP send is retained for a later retry without recording an SMTP error message', async () => {
  let update;
  User.find = () => ({ select: async () => [{ _id: 'user-1', email: 'person@example.com' }] });
  Notification.create = async () => ({ _id: 'email-notification-1', status: 'pending' });
  Notification.findOneAndUpdate = async (...args) => (args[2].upsert
    ? { _id: 'email-notification-1', status: 'pending' }
    : { _id: 'email-notification-1', title: 'Task updated', body: 'A task changed.', status: 'processing', deliveryAttempts: 1 });
  Notification.updateOne = async (filter, document) => { update = { filter, document }; };

  await sendEmailNotifications(
    ['user-1'],
    { title: 'Task updated', body: 'A task changed.' },
    { sendMail: async () => { throw Object.assign(new Error('smtp host unavailable'), { code: 'ECONNRESET' }); } },
  );

  assert.equal(update.document.$set.status, 'failed');
  assert.equal(update.document.$set.failureCode, 'ECONNRESET');
  assert.ok(update.document.$set.nextAttemptAt instanceof Date);
});

test('retry worker sends an eligible pending email delivery once', async () => {
  const now = new Date('2026-11-20T10:00:00.000Z');
  let sent = 0;
  let finalUpdate;
  mongoose.connection.readyState = 1;
  Notification.updateMany = async () => ({ modifiedCount: 0 });
  Notification.find = () => ({
    sort() { return this; },
    limit() { return this; },
    lean: async () => [{ _id: 'email-notification-1', user: 'user-1', title: 'Task updated', body: 'A task changed.', status: 'pending' }],
  });
  User.find = () => ({ select: async () => [{ _id: 'user-1', email: 'person@example.com' }] });
  Notification.findOneAndUpdate = async () => ({
    _id: 'email-notification-1', title: 'Task updated', body: 'A task changed.', status: 'processing', deliveryAttempts: 1,
  });
  Notification.updateOne = async (filter, document) => { finalUpdate = { filter, document }; };

  const delivered = await retryEmailNotifications({ sendMail: async () => { sent += 1; } }, now);

  assert.equal(delivered, 1);
  assert.equal(sent, 1);
  assert.equal(finalUpdate.document.$set.status, 'sent');
});

test('unavailable recipients do not block later email deliveries and remain manually retryable', async () => {
  const now = new Date('2026-11-20T10:00:00.000Z');
  const records = Array.from({ length: 100 }, (_, index) => ({ _id: `unavailable-${index}`, user: index % 2 ? 'inactive' : 'no-email', channel: 'email', status: 'pending', deliveryAttempts: 0 }));
  records.push({ _id: 'deliverable', user: 'active', channel: 'email', status: 'pending', deliveryAttempts: 0, title: 'Reminder', body: 'Task due' });
  const sent = [];
  mongoose.connection.readyState = 1;
  Notification.updateMany = async () => ({});
  Notification.find = (filter) => {
    assert.deepEqual(filter.failureCode, { $ne: 'RECIPIENT_UNAVAILABLE' });
    return { sort() { return this; }, limit(value) { assert.equal(value, 100); return this; }, lean: async () => records.filter((record) => ['pending', 'failed'].includes(record.status) && record.failureCode !== 'RECIPIENT_UNAVAILABLE').slice(0, 100).map((record) => ({ ...record })) };
  };
  User.find = () => ({ select: async () => [{ _id: 'active', email: 'active@example.com' }, { _id: 'no-email', email: '' }] });
  Notification.updateOne = async (filter, update) => {
    const record = records.find((item) => item._id === filter._id);
    if (filter.status?.$in) {
      assert.equal(filter.channel, 'email');
      assert.equal(filter.deliveryAttempts, record.deliveryAttempts);
      assert.deepEqual(filter.status.$in, ['pending', 'failed']);
    }
    if (filter.status === 'processing') assert.equal(record.status, 'processing');
    Object.assign(record, update.$set);
    if (update.$unset?.nextAttemptAt) delete record.nextAttemptAt;
  };
  Notification.findOneAndUpdate = async (filter) => {
    const record = records.find((item) => item._id === filter._id);
    record.status = 'processing';
    record.deliveryAttempts += 1;
    return { ...record };
  };
  const mailer = { sendMail: async (message) => { sent.push(message.to); } };

  assert.equal(await retryEmailNotifications(mailer, now), 0);
  assert.ok(records.slice(0, 100).every((record) => record.status === 'failed' && record.failureCode === 'RECIPIENT_UNAVAILABLE' && record.deliveryAttempts === 0));
  assert.equal(await retryEmailNotifications(mailer, now), 1);
  assert.deepEqual(sent, ['active@example.com']);
  assert.equal(records[100].status, 'sent');
});

test('reporting change email names the new reporting person', async () => {
  let message;
  let calls = 0;
  User.find = () => ({ select: async () => [{ _id: 'user-1', email: 'person@example.com' }] });
  Notification.findOneAndUpdate = async () => {
    calls += 1;
    return calls === 1 ? { _id: 'delivery', status: 'pending' } : { _id: 'delivery', title: 'Reporting relationship updated', body: 'You now report to New Manager.', metadata: { type: 'user.reporting-changed' }, deliveryAttempts: 1 };
  };
  Notification.updateOne = async () => ({});
  await sendEmailNotifications(['user-1'], { title: 'Reporting relationship updated', body: 'You now report to New Manager.', metadata: { type: 'user.reporting-changed' }, idempotencyKey: 'reporting-change-1' }, { sendMail: async (value) => { message = value; } });
  assert.match(message.text, /You now report to New Manager/);
  assert.match(message.html, /Account notification/);
  assert.match(message.text, /\/notifications/);
});
