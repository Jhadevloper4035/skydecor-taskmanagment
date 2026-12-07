import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import mongoose from 'mongoose';
import { resetUserPassword, updateUser } from '../src/controllers/user.controller.js';
import { User } from '../src/models/user.model.js';
import { AuthSession } from '../src/models/auth-session.model.js';
import { PasswordResetOtp } from '../src/models/password-reset-otp.model.js';
import { AuditLog } from '../src/models/audit-log.model.js';
import { verifyPassword } from '../src/services/password.service.js';

const original = { find: User.findById, update: User.findByIdAndUpdate, revoke: AuthSession.updateMany, otp: PasswordResetOtp.deleteMany, audit: AuditLog.create, transaction: mongoose.connection.transaction };
beforeEach(() => { mongoose.connection.transaction = async (fn) => fn({}); });
afterEach(() => { User.findById = original.find; User.findByIdAndUpdate = original.update; AuthSession.updateMany = original.revoke; PasswordResetOtp.deleteMany = original.otp; AuditLog.create = original.audit; mongoose.connection.transaction = original.transaction; });
const id = new mongoose.Types.ObjectId();
function response() { return { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } }; }

test('only admin can reset passwords and the normal edit route rejects password changes', async () => {
  const denied = response();
  await resetUserPassword({ user: { role: 'manager' }, params: { id: String(id) }, body: { password: 'valid-password' } }, denied);
  assert.equal(denied.statusCode, 403);
  const legacy = response();
  await updateUser({ user: { role: 'manager' }, params: { id: String(id) }, body: { password: 'valid-password' } }, legacy);
  assert.equal(legacy.statusCode, 400);
});

test('admin password reset hashes the password, invalidates sessions and audits the action', async () => {
  User.findById = async () => ({ _id: id, role: 'sales', status: 'active' });
  let update, revoked, otp, audit;
  User.findByIdAndUpdate = async (_id, data) => { update = data; return { _id: id }; };
  AuthSession.updateMany = async (filter) => { revoked = filter; };
  PasswordResetOtp.deleteMany = async (filter) => { otp = filter; };
  AuditLog.create = async (data) => { audit = Array.isArray(data) ? data[0] : data; return Array.isArray(data) ? data : [data]; };
  const result = response();
  await resetUserPassword({ user: { _id: id, role: 'admin' }, params: { id: String(id) }, body: { password: 'new safe password' } }, result);
  assert.equal(result.statusCode, 200);
  assert.equal(await verifyPassword('new safe password', update.passwordHash), true);
  assert.ok(update.sessionVersion);
  assert.deepEqual(revoked, { user: id, revokedAt: null });
  assert.deepEqual(otp, { user: id });
  assert.equal(audit.action, 'admin-password-reset');
  assert.doesNotMatch(JSON.stringify(audit), /new safe password/);
});

test('admin password reset validates input before any database write', async () => {
  User.findById = async () => { throw new Error('should not query'); };
  const result = response();
  await resetUserPassword({ user: { role: 'admin' }, params: { id: String(id) }, body: { password: 'short' } }, result);
  assert.equal(result.statusCode, 400);
});

test('admin cannot reset a superadmin password', async () => {
  User.findById = async () => ({ _id: id, role: 'superadmin', status: 'active' });
  User.findByIdAndUpdate = async () => { throw new Error('must not update'); };
  const result = response();
  await resetUserPassword({ user: { role: 'admin' }, params: { id: String(id) }, body: { password: 'valid-password' } }, result);
  assert.equal(result.statusCode, 403);
});

test('admin cannot change a superadmin account', async () => {
  User.findById = async () => ({ _id: id, role: 'superadmin', status: 'active' });
  User.findByIdAndUpdate = async () => { throw new Error('must not update'); };
  const result = response();
  await updateUser({ user: { role: 'admin' }, params: { id: String(id) }, body: { status: 'inactive' } }, result);
  assert.equal(result.statusCode, 403);
});

test('locking a user changes the session version and revokes their sessions', async () => {
  User.findById = async () => ({ _id: id, role: 'sales', status: 'active' });
  let update, revoked, audit;
  User.findByIdAndUpdate = async (_id, data) => { update = data; return { _id: id, role: 'sales', ...data }; };
  AuthSession.updateMany = async (filter) => { revoked = filter; };
  PasswordResetOtp.deleteMany = async () => ({});
  AuditLog.create = async (data) => { audit = Array.isArray(data) ? data[0] : data; return Array.isArray(data) ? data : [data]; };
  const result = response();
  await updateUser({ user: { _id: id, role: 'admin' }, params: { id: String(id) }, body: { status: 'suspended' } }, result);
  assert.equal(result.statusCode, 200);
  assert.ok(update.sessionVersion);
  assert.deepEqual(revoked, { user: id, revokedAt: null });
  assert.equal(audit.action, 'account-locked');
});

test('login detail changes are not written when the audit record cannot be saved', async () => {
  User.findById = async () => ({ _id: id, role: 'sales', email: 'old@example.com', phone: '123456', status: 'active' });
  let updated = false;
  User.findByIdAndUpdate = async () => { updated = true; };
  AuditLog.create = async () => { throw new Error('audit unavailable'); };
  await assert.rejects(updateUser({ user: { _id: id, role: 'admin' }, params: { id: String(id) }, body: { email: 'new@example.com' } }, response()), /audit unavailable/);
  assert.equal(updated, false);
});
