import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import { setupAdmin, setupStatus } from '../src/controllers/setup.controller.js';
import { User } from '../src/models/user.model.js';
import { verifyPassword } from '../src/services/password.service.js';

const originalExists = User.exists;
const originalCreate = User.create;
const originalCollection = mongoose.connection.collection;

afterEach(() => {
  User.exists = originalExists;
  User.create = originalCreate;
  mongoose.connection.collection = originalCollection;
});

function response() {
  return { statusCode: 200, set() {}, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}

const validBody = () => ({ setupSecret: env.authSecret, name: 'First User', email: 'admin@example.com', phone: '1234567890', password: 'secure-password' });

test('setup status is unavailable once an account exists', async () => {
  User.exists = async () => ({ _id: 'admin-1' });
  const result = response();
  await setupStatus({}, result);
  assert.equal(result.body.available, false);
});

test('setup rejects wrong secrets and existing users', async () => {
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
  let claimed = false;
  let user;
  User.exists = async () => Boolean(user);
  User.create = async (data) => { user = data; };
  mongoose.connection.collection = () => ({
    insertOne: async () => { if (claimed) throw Object.assign(new Error('duplicate'), { code: 11000 }); claimed = true; },
    deleteOne: async () => { claimed = false; },
  });
  const first = response();
  const second = response();
  await Promise.all([setupAdmin({ body: validBody() }, first), setupAdmin({ body: validBody() }, second)]);
  assert.deepEqual([first.statusCode, second.statusCode].sort(), [201, 403]);
  assert.equal(user.role, 'admin');
  assert.equal(await verifyPassword('secure-password', user.passwordHash), true);
  assert.equal('setupSecret' in user, false);
});

test('setup validates account data before claiming setup', async () => {
  User.exists = async () => false;
  const result = response();
  await setupAdmin({ body: { ...validBody(), email: 'invalid', password: 'short' } }, result);
  assert.equal(result.statusCode, 400);
});
