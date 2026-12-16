import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import mongoose from 'mongoose';
import { authRouter } from '../src/routes/auth.routes.js';
import { userRouter } from '../src/routes/user.routes.js';
import { BlockedToken } from '../src/models/blocked-token.model.js';
import { RateLimit } from '../src/models/rate-limit.model.js';
import { Role } from '../src/models/role.model.js';
import { User } from '../src/models/user.model.js';
import { createAccessToken } from '../src/services/token.service.js';
import { createUserValidation, firstValidationError, updateUserValidation } from '../src/validators/user.validation.js';
import { errorHandler } from '../src/middleware/error.middleware.js';

async function validate(chains, data, params = {}) {
  const req = { body: data, params };
  for (const chain of chains) if (chain.run) await chain.run(req);
  return firstValidationError(req);
}

test('user validation accepts valid data and rejects malformed fields', async () => {
  const id = new mongoose.Types.ObjectId().toString();
  const valid = { name: 'Example User', email: 'user@example.com', phone: '+91 98765 43210', role: 'sales', status: 'active', timezone: 'Asia/Kolkata', manager: id, additionalDirectors: [], reportingTo: [] };
  assert.equal(await validate(createUserValidation, valid), null);
  for (const patch of [{ name: { $ne: null } }, { email: ['x@example.com'] }, { phone: 'abc123456' }, { role: 3 }, { manager: 'invalid' }, { reportingTo: [{ $ne: null }] }, { timezone: 'Invalid/Timezone' }]) {
    assert.ok(await validate(createUserValidation, { ...valid, ...patch }));
  }
  assert.equal(await validate(updateUserValidation, { name: 'Changed', manager: null }, { id }), null);
  assert.ok(await validate(updateUserValidation, { status: 'unknown' }, { id }));
  assert.ok(await validate(updateUserValidation, { name: 'Changed' }, { id: 'invalid' }));
});

test('user and authentication routes reject invalid input without exposing submitted secrets', async () => {
  const original = { userFind: User.findById, userCreate: User.create, roleExists: Role.exists, blockedExists: BlockedToken.exists, rate: RateLimit.findOneAndUpdate };
  const userId = new mongoose.Types.ObjectId().toString();
  User.findById = () => ({ select: async () => ({ _id: userId, role: 'admin', status: 'active' }) });
  BlockedToken.exists = async () => false;
  Role.exists = async () => true;
  User.create = async (data) => ({ _id: new mongoose.Types.ObjectId(), ...data });
  RateLimit.findOneAndUpdate = async () => ({ count: 1, windowExpiresAt: new Date(Date.now() + 60000) });
  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRouter);
  app.use('/api/users', userRouter);
  app.use(errorHandler);
  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
    listener.once('error', reject);
  });
  const token = createAccessToken({ id: userId, role: 'admin' });
  const request = (path, payload, authenticated = false, method = 'POST') => fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(authenticated ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(payload),
  });
  try {
    const denied = await request('/api/users', { name: {} });
    assert.equal(denied.status, 401);
    const invalidUser = await request('/api/users', { name: 'Test', email: 'test@example.com', phone: { $ne: null }, role: 'sales' }, true);
    assert.equal(invalidUser.status, 400);
    assert.match((await invalidUser.json()).error.message, /mobile/i);
    const invalidUpdate = await request(`/api/users/${userId}`, { reportingTo: 'not-an-array' }, true, 'PATCH');
    assert.equal(invalidUpdate.status, 400);
    const validUser = await request('/api/users', { name: 'Test', email: 'test@example.com', phone: '+91 98765 43210', role: 'sales', status: 'inactive' }, true);
    assert.equal(validUser.status, 201);
    const invalidReset = await request('/api/auth/password-reset/confirm', { email: 'test@example.com', code: '123456', password: 'secret' });
    assert.equal(invalidReset.status, 400);
    const response = await invalidReset.text();
    assert.doesNotMatch(response, /123456|secret|test@example.com/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    User.findById = original.userFind;
    User.create = original.userCreate;
    Role.exists = original.roleExists;
    BlockedToken.exists = original.blockedExists;
    RateLimit.findOneAndUpdate = original.rate;
  }
});
