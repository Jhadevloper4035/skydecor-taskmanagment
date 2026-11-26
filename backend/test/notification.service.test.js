import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import mongoose from 'mongoose';
import { existsSync } from 'node:fs';
import { Notification } from '../src/models/notification.model.js';
import { User } from '../src/models/user.model.js';
import { buildWelcomeEmail, retryEmailNotifications, sendEmailNotifications, sendPasswordResetOtp } from '../src/services/notification.service.js';

const originalUserFind = User.find;
const originalNotificationFind = Notification.find;
const originalNotificationCreate = Notification.create;
const originalNotificationFindOneAndUpdate = Notification.findOneAndUpdate;
const originalNotificationUpdateOne = Notification.updateOne;
const originalNotificationUpdateMany = Notification.updateMany;
const originalConnectionReadyState = mongoose.connection.readyState;

afterEach(() => {
  User.find = originalUserFind;
  Notification.find = originalNotificationFind;
  Notification.create = originalNotificationCreate;
  Notification.findOneAndUpdate = originalNotificationFindOneAndUpdate;
  Notification.updateOne = originalNotificationUpdateOne;
  Notification.updateMany = originalNotificationUpdateMany;
  mongoose.connection.readyState = originalConnectionReadyState;
});

test('email notification records a successful SMTP delivery for an active user', async () => {
  const calls = [];
  let update;
  let message;
  User.find = (query) => {
    assert.deepEqual(query, { _id: { $in: ['user-1'] }, status: 'active' });
    return { select: async () => [{ _id: 'user-1', email: 'person@example.com' }] };
  };
  Notification.findOneAndUpdate = async (...args) => {
    calls.push(args);
    return calls.length === 1
      ? { _id: 'email-notification-1', status: 'pending' }
      : { _id: 'email-notification-1', title: 'Task updated', body: 'A task changed.', status: 'processing', deliveryAttempts: 1 };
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
  assert.equal(update.filter.status, 'processing');
  assert.equal(update.document.$set.status, 'sent');
});

test('welcome email includes account details without exposing a password', () => {
  const email = buildWelcomeEmail({
    name: 'Asha <Khan>',
    email: 'asha@example.com',
    role: 'team-lead',
    phone: '12345',
    designation: 'Lead <Sales>',
    timezone: 'Asia/Kolkata',
    reportingPerson: { name: 'Rohan Mehta', email: 'rohan@example.com', role: 'manager' },
    passwordSetupUrl: 'https://portal.skydecor.test/auth/reset-pass?email=asha%40example.com',
  });

  assert.match(email.html, /Asha &lt;Khan&gt;/);
  assert.match(email.html, /Rohan Mehta \(Manager\)/);
  assert.match(email.html, /Lead &lt;Sales&gt;/);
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
