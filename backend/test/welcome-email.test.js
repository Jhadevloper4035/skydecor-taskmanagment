import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { sendUserWelcomeEmail } from '../src/controllers/user.controller.js';
import { User } from '../src/models/user.model.js';
import { Notification } from '../src/models/notification.model.js';
import { AuditLog } from '../src/models/audit-log.model.js';
import { env } from '../src/config/env.js';

const original = { findById: User.findById, update: Notification.findOneAndUpdate, audit: AuditLog.create, enabled: env.email.enabled };
afterEach(() => { User.findById = original.findById; Notification.findOneAndUpdate = original.update; AuditLog.create = original.audit; env.email.enabled = original.enabled; });
const id = '507f1f77bcf86cd799439011';
function response() { return { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } }; }

test('welcome emails are restricted to admins and valid IDs', async () => {
  const denied = response();
  await sendUserWelcomeEmail({ user: { role: 'sales' }, params: { id } }, denied);
  assert.equal(denied.statusCode, 403);
  const invalid = response();
  await sendUserWelcomeEmail({ user: { role: 'admin' }, params: { id: 'invalid' } }, invalid);
  assert.equal(invalid.statusCode, 400);
});

test('welcome email requires configured SMTP and an active user', async () => {
  env.email.enabled = false;
  const missingSmtp = response();
  await sendUserWelcomeEmail({ user: { role: 'admin' }, params: { id } }, missingSmtp);
  assert.equal(missingSmtp.statusCode, 503);
  env.email.enabled = true;
  User.findById = async () => ({ _id: id, status: 'suspended', email: 'user@example.com' });
  const inactive = response();
  await sendUserWelcomeEmail({ user: { role: 'admin' }, params: { id } }, inactive);
  assert.equal(inactive.statusCode, 409);
});

test('an admin queues a welcome email and starts a delivery attempt immediately', async () => {
  env.email.enabled = true;
  User.findById = async () => ({ _id: id, name: 'User', email: 'user@example.com', status: 'active', role: 'sales' });
  AuditLog.create = async () => ({});
  let delivery;
  let claim;
  Notification.findOneAndUpdate = async (filter, update) => {
    if (update.$setOnInsert) { delivery = update.$setOnInsert; return { _id: id, status: 'pending' }; }
    claim = filter;
    return null;
  };
  const res = response();
  await sendUserWelcomeEmail({ user: { role: 'admin', _id: id }, params: { id } }, res);
  assert.equal(res.statusCode, 202);
  assert.equal(delivery.channel, 'email');
  assert.equal(delivery.metadata.template, 'welcome');
  assert.match(delivery.metadata.passwordSetupUrl, /\/auth\/reset-pass\?email=/);
  assert.equal(delivery.user, id);
  assert.equal(claim._id, id);
  assert.equal(claim.channel, 'email');
});
