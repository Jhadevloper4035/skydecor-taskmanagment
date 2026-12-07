import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { env } from '../src/config/env.js';
import { setupAdmin, setupStatus } from '../src/controllers/setup.controller.js';
import { User } from '../src/models/user.model.js';
import { userRouter } from '../src/routes/user.routes.js';
import { bulkCreateUsers, createUser, updateUser } from '../src/controllers/user.controller.js';
import { verifyPassword } from '../src/services/password.service.js';

const originalExists = User.exists;
const originalCreate = User.create;
const originalCreateIndex = User.collection.createIndex;

afterEach(() => {
  User.exists = originalExists;
  User.create = originalCreate;
  User.collection.createIndex = originalCreateIndex;
});

test('admin cannot create or promote a superadmin through user routes', async () => {
  const handler = userRouter.stack.find((layer) => layer.route?.path === '/superadmin' && layer.route.methods.post).route.stack.at(-1).handle;
  const dedicated = response();
  await handler({ user: { role: 'admin' } }, dedicated);
  assert.equal(dedicated.statusCode, 403);

  const created = response();
  await createUser({ user: { role: 'admin' }, body: { role: 'superadmin', password: 'secure-password' } }, created);
  assert.equal(created.statusCode, 400);

  const promoted = response();
  await updateUser({ user: { role: 'admin' }, params: { id: 'user-1' }, body: { role: 'superadmin' } }, promoted);
  assert.equal(promoted.statusCode, 400);

  const bulk = response();
  await bulkCreateUsers({ user: { role: 'admin' }, body: { users: [{ name: 'Monitor', email: 'monitor@example.com', phone: '123456', role: 'superadmin' }] } }, bulk);
  assert.equal(bulk.body.data[0].status, 'failed');
});

function response() {
  return { statusCode: 200, set() {}, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}

env.setupSecret = 'test-setup-secret-distinct-from-auth-secret';
const validBody = () => ({ setupSecret: env.setupSecret, name: 'First User', email: 'admin@example.com', phone: '1234567890', password: 'secure-password' });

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

test('setup stays unavailable when no separate setup secret is configured', async () => {
  const secret = env.setupSecret;
  env.setupSecret = undefined;
  try {
    const status = response();
    await setupStatus({}, status);
    assert.equal(status.body.available, false);
    const setup = response();
    await setupAdmin({ body: { ...validBody(), setupSecret: env.authSecret } }, setup);
    assert.equal(setup.statusCode, 403);
  } finally {
    env.setupSecret = secret;
  }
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
