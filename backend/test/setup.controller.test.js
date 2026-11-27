import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { env } from '../src/config/env.js';
import { createSuperadmin, setupAdmin, setupStatus } from '../src/controllers/setup.controller.js';
import { User } from '../src/models/user.model.js';
import { AuditLog } from '../src/models/audit-log.model.js';
import { verifyPassword } from '../src/services/password.service.js';

const originalExists = User.exists;
const originalCreate = User.create;
const originalCreateIndex = User.collection.createIndex;
const originalAuditCreate = AuditLog.create;

afterEach(() => {
  User.exists = originalExists;
  User.create = originalCreate;
  User.collection.createIndex = originalCreateIndex;
  AuditLog.create = originalAuditCreate;
});

test('superadmin setup enforces uniqueness and hashes the password', async () => {
  let saved;
  let indexOptions;
  User.collection.createIndex = async (keys, options) => { indexOptions = options; };
  User.create = async (data) => {
    if (saved) throw Object.assign(new Error('duplicate'), { code: 11000 });
    saved = { _id: 'user-1', ...data };
    return saved;
  };
  AuditLog.create = async () => ({});
  const request = { user: { _id: 'admin-1' }, body: { name: 'Monitor', email: 'monitor@example.com', phone: '123456', password: 'secure-password' } };
  const first = response();
  const second = response();
  await createSuperadmin(request, first);
  await createSuperadmin(request, second);
  assert.equal(first.statusCode, 201);
  assert.equal(second.statusCode, 409);
  assert.deepEqual(indexOptions.partialFilterExpression, { role: 'superadmin' });
  assert.equal(indexOptions.unique, true);
  assert.equal(await verifyPassword('secure-password', saved.passwordHash), true);
  assert.equal(first.body.data.passwordHash, undefined);
});

function response() {
  return { statusCode: 200, set() {}, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}

const validBody = () => ({ setupSecret: env.authSecret, name: 'First User', email: 'admin@example.com', phone: '1234567890', password: 'secure-password' });

test('setup availability depends on whether an admin exists', async () => {
  let filter;
  User.exists = async (query) => { filter = query; return { _id: 'admin-1' }; };
  const result = response();
  await setupStatus({}, result);
  assert.equal(result.body.available, false);
  assert.deepEqual(filter, { role: 'admin' });
  User.exists = async () => null;
  const available = response();
  await setupStatus({}, available);
  assert.equal(available.body.available, true);
});

test('setup rejects wrong secrets and an existing admin', async () => {
  User.exists = async () => false;
  const wrong = response();
  await setupAdmin({ body: { ...validBody(), setupSecret: 'wrong' } }, wrong);
  assert.equal(wrong.statusCode, 403);
  User.exists = async () => true;
  const existing = response();
  await setupAdmin({ body: validBody() }, existing);
  assert.equal(existing.statusCode, 403);
});

test('setup creates only one admin with a hashed password', async () => {
  let user;
  let indexOptions;
  User.exists = async (query) => { assert.deepEqual(query, { role: 'admin' }); return false; };
  User.collection.createIndex = async (keys, options) => { assert.deepEqual(keys, { role: 1 }); indexOptions = options; };
  User.create = async (data) => { if (user) throw Object.assign(new Error('duplicate'), { code: 11000 }); user = data; };
  const first = response();
  const second = response();
  await Promise.all([setupAdmin({ body: validBody() }, first), setupAdmin({ body: validBody() }, second)]);
  assert.deepEqual([first.statusCode, second.statusCode].sort(), [201, 409]);
  assert.equal(indexOptions.unique, true);
  assert.deepEqual(indexOptions.partialFilterExpression, { role: 'admin' });
  assert.equal(user.role, 'admin');
  assert.equal(await verifyPassword('secure-password', user.passwordHash), true);
  assert.equal('setupSecret' in user, false);
});

test('setup validates account data before creating the unique index', async () => {
  User.exists = async () => false;
  User.collection.createIndex = async () => { throw new Error('index should not be created'); };
  const result = response();
  await setupAdmin({ body: { ...validBody(), email: 'invalid', password: 'short' } }, result);
  assert.equal(result.statusCode, 400);
});
