import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { AuthSession } from '../src/models/auth-session.model.js';
import { AuthSessionFamily } from '../src/models/auth-session-family.model.js';
import { AuditLog } from '../src/models/audit-log.model.js';
import { BlockedToken } from '../src/models/blocked-token.model.js';
import { PasswordResetOtp } from '../src/models/password-reset-otp.model.js';
import { RateLimit } from '../src/models/rate-limit.model.js';
import { User } from '../src/models/user.model.js';
import { changePassword, login, resetPassword } from '../src/controllers/auth.controller.js';
import { rateLimit } from '../src/middleware/rate-limit.middleware.js';
import { createAccessTokenPair, isAccessTokenBlocked, rotateSession } from '../src/services/auth-session.service.js';
import { createPasswordResetCode, hashPassword, hashPasswordResetCode, verifyPassword, verifyPasswordResetCode } from '../src/services/password.service.js';
import { createAccessToken, hashRefreshToken, verifyAccessToken } from '../src/services/token.service.js';
import { authenticate, authorizeRoles } from '../src/middleware/auth.middleware.js';

const originals = {
  authCreate: AuthSession.create,
  authFindOne: AuthSession.findOne,
  authFindOneAndUpdate: AuthSession.findOneAndUpdate,
  authUpdateMany: AuthSession.updateMany,
  familyCreate: AuthSessionFamily.create,
  familyFindOneAndUpdate: AuthSessionFamily.findOneAndUpdate,
  familyExists: AuthSessionFamily.exists,
  blockedExists: BlockedToken.exists,
  blockedUpdateOne: BlockedToken.updateOne,
  rateFindOne: RateLimit.findOne,
  rateFindOneAndUpdate: RateLimit.findOneAndUpdate,
  userFindOne: User.findOne,
  userFind: User.find,
  userFindById: User.findById,
  userUpdateOne: User.updateOne,
  otpFindOne: PasswordResetOtp.findOne,
  otpFindOneAndUpdate: PasswordResetOtp.findOneAndUpdate,
  otpFindOneAndDelete: PasswordResetOtp.findOneAndDelete,
  otpUpdateOne: PasswordResetOtp.updateOne,
  auditCreate: AuditLog.create,
};

afterEach(() => {
  AuthSession.create = originals.authCreate;
  AuthSession.findOne = originals.authFindOne;
  AuthSession.findOneAndUpdate = originals.authFindOneAndUpdate;
  AuthSession.updateMany = originals.authUpdateMany;
  AuthSessionFamily.create = originals.familyCreate;
  AuthSessionFamily.findOneAndUpdate = originals.familyFindOneAndUpdate;
  AuthSessionFamily.exists = originals.familyExists;
  BlockedToken.exists = originals.blockedExists;
  BlockedToken.updateOne = originals.blockedUpdateOne;
  RateLimit.findOne = originals.rateFindOne;
  RateLimit.findOneAndUpdate = originals.rateFindOneAndUpdate;
  User.findOne = originals.userFindOne;
  User.find = originals.userFind;
  User.findById = originals.userFindById;
  User.updateOne = originals.userUpdateOne;
  PasswordResetOtp.findOne = originals.otpFindOne;
  PasswordResetOtp.findOneAndUpdate = originals.otpFindOneAndUpdate;
  PasswordResetOtp.findOneAndDelete = originals.otpFindOneAndDelete;
  PasswordResetOtp.updateOne = originals.otpUpdateOne;
  AuditLog.create = originals.auditCreate;
});

test('password hashing verifies only the original password', async () => {
  const hash = await hashPassword('secret-password');

  assert.equal(await verifyPassword('secret-password', hash), true);
  assert.equal(await verifyPassword('wrong-password', hash), false);
});

test('password reset codes are six digits and only their keyed hash verifies', () => {
  const code = createPasswordResetCode();
  const codeHash = hashPasswordResetCode(code);

  assert.match(code, /^\d{6}$/);
  assert.equal(verifyPasswordResetCode(code, codeHash), true);
  assert.equal(verifyPasswordResetCode('000000', codeHash), code === '000000');
});

test('access token contains user id and role', () => {
  const token = createAccessToken({ id: 'user-1', role: 'admin' });
  const claims = verifyAccessToken(token);

  assert.equal(claims.sub, 'user-1');
  assert.equal(claims.role, 'admin');
  assert.equal(claims.type, 'access');
  assert.ok(claims.jti);
  assert.ok(claims.exp > claims.iat);
});

test('access token verification rejects tampered tokens', () => {
  const token = createAccessToken({ id: 'user-1', role: 'admin' });
  const [header, payload] = token.split('.');

  assert.equal(verifyAccessToken(`${header}.${payload}.bad-signature`), null);
});

test('an access token is rejected after its session version changes', async () => {
  const token = createAccessToken({ id: 'user-1', role: 'sales', sessionVersion: 'old' });
  BlockedToken.exists = async () => false;
  User.findById = () => ({ select: async () => ({ _id: 'user-1', role: 'sales', status: 'active', sessionVersion: 'new' }) });
  let error;
  await authenticate({ get: () => `Bearer ${token}` }, {}, (value) => { error = value; });
  assert.equal(error?.statusCode, 401);
});

test('superadmin inherits admin route access without inheriting other roles', async () => {
  const token = createAccessToken({ id: 'superadmin-1', role: 'superadmin' });
  BlockedToken.exists = async () => false;
  User.findById = () => ({ select: async () => ({ _id: 'superadmin-1', role: 'superadmin', status: 'active' }) });
  const request = { get: () => `Bearer ${token}`, baseUrl: '/api/tasks', path: '/', method: 'GET' };
  let error;
  await authenticate(request, {}, (value) => { error = value; });
  assert.equal(error, undefined);
  for (const [roles, allowed] of [[['admin'], true], [['superadmin'], true], [['director'], false]]) {
    let result;
    authorizeRoles(...roles)(request, {}, (value) => { result = value; });
    assert.equal(result?.statusCode, allowed ? undefined : 403);
  }
});

test('an old refresh session cannot be rotated after the session version changes', async () => {
  AuthSession.findOneAndUpdate = () => ({ populate: async () => ({ sessionVersion: 'old', user: { _id: 'user-1', status: 'active', role: 'sales', sessionVersion: 'new' } }) });
  assert.equal(await rotateSession('old-refresh-token', { get: () => '', ip: '127.0.0.1' }), null);
});

test('refresh rotation revokes old session and blocks old access token id', async () => {
  const user = { _id: 'user-1', id: 'user-1', role: 'admin', status: 'active' };
  const oldAccess = createAccessTokenPair(user);
  let createdSession;
  let blockedJti;
  let atomicFilter;
  let atomicUpdate;
  const session = {
    _id: 'legacy-session',
    user,
    accessTokenJti: oldAccess.accessTokenJti,
    expiresAt: new Date(Date.now() + 1000),
    revokedAt: null,
  };

  AuthSession.findOneAndUpdate = (filter, update) => {
    atomicFilter = filter;
    atomicUpdate = update;
    session.revokedAt = update.revokedAt;
    session.replacedBy = update.replacedBy;
    return { populate: async () => session };
  };
  AuthSession.create = async (body) => {
    createdSession = body;
    return body;
  };
  BlockedToken.updateOne = async (filter) => {
    blockedJti = filter.jti;
  };
  AuthSessionFamily.findOneAndUpdate = async () => ({ _id: 'legacy-session' });

  const rotated = await rotateSession('refresh-token', { get: () => 'test-agent', ip: '127.0.0.1' });

  assert.ok(rotated.accessToken);
  assert.ok(rotated.refreshToken);
  assert.equal(atomicFilter.tokenHash, hashRefreshToken('refresh-token'));
  assert.equal(atomicFilter.revokedAt, null);
  assert.ok(atomicFilter.expiresAt.$gt instanceof Date);
  assert.equal(session.revokedAt instanceof Date, true);
  assert.equal(session.replacedBy, atomicUpdate.replacedBy);
  assert.equal(blockedJti, oldAccess.accessTokenJti);
  assert.equal(createdSession.user, 'user-1');
});

test('refresh token reuse revokes only the affected session family', async () => {
  const user = { _id: 'user-1', id: 'user-1', role: 'admin', status: 'active' };
  let familyUpdate;
  const session = {
    _id: 'session-1', familyId: 'family-1',
    user,
    expiresAt: new Date(Date.now() + 1000),
    revokedAt: new Date(),
  };

  AuthSession.findOneAndUpdate = () => ({ populate: async () => null });
  AuthSession.findOne = () => ({ populate: async () => session });
  AuthSessionFamily.findOneAndUpdate = async (filter, update) => { familyUpdate = { filter, update }; return {}; };
  User.updateOne = async () => { throw new Error('other sessions must remain valid'); };
  AuthSession.updateMany = async () => { throw new Error('other sessions must not be revoked'); };

  assert.equal(await rotateSession('used-refresh-token', { get: () => '', ip: '127.0.0.1' }), null);
  assert.deepEqual(familyUpdate.filter, { _id: 'family-1' });
  assert.ok(familyUpdate.update.$set.revokedAt instanceof Date);
});

test('concurrent token reuse invalidates a replacement created after session revocation', async () => {
  const user = { _id: 'user-1', id: 'user-1', role: 'sales', status: 'active', sessionVersion: 'original' };
  const originalSession = { _id: 'session-1', familyId: 'family-1', expiresAt: new Date(Date.now() + 60000), user: { ...user }, sessionVersion: 'original', accessTokenJti: 'old-jti' };
  let claimed = false;
  let allowCreate;
  let createStarted;
  const creating = new Promise((resolve) => { createStarted = resolve; });
  const proceed = new Promise((resolve) => { allowCreate = resolve; });
  let created;
  AuthSession.findOneAndUpdate = () => ({ populate: async () => { if (claimed) return null; claimed = true; return originalSession; } });
  AuthSession.findOne = () => ({ populate: async () => ({ ...originalSession, revokedAt: new Date() }) });
  AuthSession.create = async (value) => { createStarted(); await proceed; created = value; return value; };
  BlockedToken.updateOne = async () => ({});
  BlockedToken.exists = async () => false;
  let familyRevoked = false;
  AuthSessionFamily.findOneAndUpdate = async (_filter, update) => {
    if (update.$set?.revokedAt) familyRevoked = true;
    return { _id: 'family-1', ...(familyRevoked ? { revokedAt: new Date() } : {}) };
  };
  AuthSessionFamily.exists = async ({ _id }) => _id !== 'family-1' || !familyRevoked;
  User.updateOne = async () => { throw new Error('other sessions must remain valid'); };
  AuthSession.updateMany = async () => { throw new Error('other sessions must not be revoked'); };
  User.findById = () => ({ select: async () => user });
  const request = { get: () => '', ip: '127.0.0.1' };
  const first = rotateSession('same-refresh-token', request);
  await creating;
  assert.equal(await rotateSession('same-refresh-token', request), null);
  allowCreate();
  const result = await first;
  assert.equal(created.sessionVersion, 'original');
  assert.equal(user.sessionVersion, 'original');
  let error;
  await authenticate({ get: () => `Bearer ${result.accessToken}` }, {}, (value) => { error = value; });
  assert.equal(error?.statusCode, 401);
  let otherDeviceError;
  const otherDeviceToken = createAccessToken(user, { familyId: 'family-2' });
  await authenticate({ get: () => `Bearer ${otherDeviceToken}` }, {}, (value) => { otherDeviceError = value; });
  assert.equal(otherDeviceError, undefined);
  AuthSession.findOneAndUpdate = () => ({ populate: async () => ({ ...created, user: { ...user } }) });
  assert.equal(await rotateSession(result.refreshToken, request), null);
});

test('reusing a legacy token revokes its own family without revoking new sessions', async () => {
  AuthSession.findOneAndUpdate = () => ({ populate: async () => null });
  AuthSession.findOne = () => ({ populate: async () => ({ _id: 'legacy-1', user: { _id: 'user-1' }, sessionVersion: 'old', expiresAt: new Date(Date.now() + 60000), revokedAt: new Date() }) });
  let familyId;
  AuthSessionFamily.findOneAndUpdate = async (filter) => { familyId = filter._id; return {}; };
  let revoked = false;
  AuthSession.updateMany = async () => { revoked = true; };
  assert.equal(await rotateSession('old-token', { get: () => '', ip: '127.0.0.1' }), null);
  assert.equal(familyId, 'legacy-1');
  assert.equal(revoked, false);
});

test('login rejects a missing request body', async () => {
  const response = { status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  await login({ ip: '127.0.0.1' }, response);
  assert.equal(response.statusCode, 400);
});

test('login accepts mobile number as user id', async () => {
  AuthSessionFamily.create = async () => ({});
  let lookup;
  let lastLoginUpdate;
  AuthSession.create = async () => ({});
  User.updateOne = async (filter, update) => {
    lastLoginUpdate = { filter, update };
  };
  User.find = (filter) => {
    lookup = filter;
    return {
      select() { return this; },
      limit: async () => [{
        _id: 'user-1',
        id: 'user-1',
        name: 'Admin',
        email: 'admin@example.com',
        role: 'admin',
        status: 'active',
        passwordHash: await hashPassword('secret-password'),
      }],
    };
  };

  const response = {
    cookies: {},
    cookie(name, value) {
      this.cookies[name] = value;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };

  await login(
    {
      body: { identifier: '98765 43210', password: 'secret-password' },
      get: () => 'test-agent',
      ip: '127.0.0.1',
    },
    response,
  );

  assert.ok(lookup.phone.test('98765 43210'));
  assert.ok(lookup.phone.test('9876543210'));
  assert.ok(lookup.phone.test('+919876543210'));
  assert.ok(lookup.phone.test('91 98765 43210'));
  assert.deepEqual(lastLoginUpdate.filter, { _id: 'user-1' });
  assert.ok(lastLoginUpdate.update.$set.lastLoginAt instanceof Date);
  assert.ok(response.body.data.accessToken);
});

test('phone login rejects ambiguous formatted duplicates', async () => {
  User.find = () => ({ select() { return this; }, limit: async () => [{ _id: 'first' }, { _id: 'second' }] });
  const response = { status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  await login({ body: { identifier: '98765 43210', password: 'secret' }, ip: '127.0.0.1' }, response);
  assert.equal(response.statusCode, 401);
});

test('phone login accepts either the local number or the country-prefixed form', async () => {
  for (const identifier of ['9876543210', '919876543210', '+91 98765 43210']) {
    let pattern;
    User.find = (query) => { pattern = query.phone; return { select() { return this; }, limit: async () => [] }; };
    const response = { status(code) { this.statusCode = code; return this; }, json() { return this; } };
    await login({ body: { identifier, password: 'incorrect' }, ip: '127.0.0.1' }, response);
    assert.ok(pattern.test('9876543210'));
    assert.ok(pattern.test('+919876543210'));
    assert.equal(response.statusCode, 401);
  }
});

test('password reset consumes the OTP, updates the hash, and revokes sessions', async () => {
  const code = '123456';
  const otp = { _id: 'otp-1', attempts: 0, codeHash: hashPasswordResetCode(code) };
  let userUpdate;
  let consumedFilter;
  let revokedFilter;
  let audit;
  User.findOne = async () => ({ _id: 'user-1', email: 'user@example.com' });
  User.updateOne = async (filter, update) => {
    userUpdate = { filter, update };
  };
  PasswordResetOtp.findOneAndUpdate = (filter, update) => {
    assert.deepEqual(filter.attempts, { $lt: 5 });
    assert.deepEqual(update, { $inc: { attempts: 1 } });
    return { select: async () => otp };
  };
  PasswordResetOtp.findOneAndDelete = async (filter) => {
    consumedFilter = filter;
    return otp;
  };
  AuthSession.updateMany = async (filter) => {
    revokedFilter = filter;
  };
  AuditLog.create = async (entry) => {
    audit = entry;
  };
  const response = {
    clearCookie(name) {
      this.clearedCookie = name;
    },
    json(body) {
      this.body = body;
      return this;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
  };

  await resetPassword(
    { body: { email: 'USER@example.com', code, password: 'new-secret-password' }, ip: '127.0.0.1' },
    response,
  );

  assert.equal(consumedFilter.codeHash, hashPasswordResetCode(code));
  assert.deepEqual(userUpdate.filter, { _id: 'user-1' });
  assert.equal(await verifyPassword('new-secret-password', userUpdate.update.$set.passwordHash), true);
  assert.ok(userUpdate.update.$set.passwordChangedAt instanceof Date);
  assert.match(userUpdate.update.$set.sessionVersion, /^[0-9a-f-]{36}$/i);
  assert.deepEqual(revokedFilter, { user: 'user-1', revokedAt: null });
  assert.deepEqual(audit, { entityType: 'user', entityId: 'user-1', action: 'password-reset', actor: 'user-1', details: 'Password reset verified by email OTP' });
  assert.equal(response.clearedCookie, 'sales_crm_refresh');
  assert.match(response.body.data.message, /Password changed/);
});

test('password change verifies the current password before revoking sessions', async () => {
  let userUpdate;
  let revokedFilter;
  User.findById = () => ({ select: async () => ({ _id: 'user-1', status: 'active', passwordHash: await hashPassword('current-password') }) });
  User.updateOne = async (filter, update) => {
    userUpdate = { filter, update };
  };
  AuthSession.updateMany = async (filter) => {
    revokedFilter = filter;
  };
  AuditLog.create = async () => {};
  const response = {
    clearCookie() {},
    json(body) {
      this.body = body;
      return this;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
  };

  await changePassword(
    { body: { currentPassword: 'current-password', password: 'new-secret-password' }, user: { _id: 'user-1' }, ip: '127.0.0.1' },
    response,
  );

  assert.equal(await verifyPassword('new-secret-password', userUpdate.update.$set.passwordHash), true);
  assert.match(userUpdate.update.$set.sessionVersion, /^[0-9a-f-]{36}$/i);
  assert.deepEqual(revokedFilter, { user: 'user-1', revokedAt: null });
  assert.match(response.body.data.message, /Password changed/);
});

test('blocked access token ids are rejected by lookup', async () => {
  BlockedToken.exists = async () => ({ _id: 'blocked-1' });

  assert.equal(await isAccessTokenBlocked({ jti: 'token-1' }), true);
});

test('rate limiter blocks after the configured attempt count', async () => {
  const hit = {
    count: 3,
    windowExpiresAt: new Date(Date.now() + 60_000),
  };
  let update;
  RateLimit.findOneAndUpdate = async (filter, body, options) => {
    update = body;
    assert.match(filter.key, /^login:127\.0\.0\.1:[a-f0-9]{64}$/);
    assert.equal(options.updatePipeline, true);
    return hit;
  };

  const req = { ip: '127.0.0.1', body: { email: 'admin@example.com' } };
  const res = {
    statusCode: 200,
    headers: {},
    set(name, value) {
      this.headers[name] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };

  await rateLimit({ scope: 'login', limit: 2, windowMs: 60_000 })(req, res, () => {
    throw new Error('next should not run');
  });

  assert.ok(Array.isArray(update));
  assert.equal(res.statusCode, 429);
  assert.equal(res.body.error.message, 'Too many attempts. Try again later.');
});
