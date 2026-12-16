import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { User } from '../src/models/user.model.js';
import { AuditLog } from '../src/models/audit-log.model.js';
import { PasswordResetOtp } from '../src/models/password-reset-otp.model.js';
import { Task } from '../src/models/task.model.js';
import { listTaskLeaderboard } from '../src/controllers/task.controller.js';
import { updateUser } from '../src/controllers/user.controller.js';
import { createSession, isAccessTokenBlocked, rotateSession } from '../src/services/auth-session.service.js';
import { AuthSession } from '../src/models/auth-session.model.js';
import { hashRefreshToken, verifyAccessToken } from '../src/services/token.service.js';

const uri = process.env.TEST_MONGO_URI;

test('unique phones, large leaderboard and isolated session reuse against MongoDB', { skip: !uri }, async () => {
  const parsed = new URL(uri);
  assert.equal(parsed.hostname, '127.0.0.1');
  assert.equal(parsed.pathname, '/codex_security_test');
  assert.notEqual(process.env.NODE_ENV, 'production');
  await mongoose.connect(uri);
  try {
    const users = User.collection;
    await users.createIndex({ phone: 1 }, { unique: true });
    const legacy = await users.insertMany([
      { email: 'legacy1@example.test', phone: '+91 98765 12340' },
      { email: 'legacy2@example.test', phone: '91-98765-12340' },
    ]);
    const migrate = (...args) => spawnSync(process.execPath, ['scripts/migrate-phone-numbers.js', ...args], { encoding: 'utf8', env: { ...process.env, MONGODB_URI: uri } });
    assert.equal(migrate().status, 1);
    assert.equal(migrate('--apply', '--confirm-app-stopped').status, 1);
    assert.equal((await users.findOne({ _id: legacy.insertedIds[0] })).phone, '+91 98765 12340');
    const resolutionDirectory = mkdtempSync(path.join(tmpdir(), 'phone-migration-test-'));
    try {
      const resolutionFile = path.join(resolutionDirectory, 'resolutions.json');
      writeFileSync(resolutionFile, JSON.stringify({ [String(legacy.insertedIds[1])]: '+91 98765 12349' }));
      assert.equal(migrate('--resolutions', resolutionFile).status, 0);
      assert.equal(migrate('--apply', '--confirm-app-stopped', '--resolutions', resolutionFile).status, 0);
      assert.equal((await users.findOne({ _id: legacy.insertedIds[0] })).phone, '+919876512340');
      assert.equal((await users.findOne({ _id: legacy.insertedIds[1] })).phone, '+919876512349');
      writeFileSync(resolutionFile, JSON.stringify({ [String(legacy.insertedIds[0])]: '+919876512349', [String(legacy.insertedIds[1])]: '+919876512340' }));
      assert.equal(migrate('--apply', '--confirm-app-stopped', '--resolutions', resolutionFile).status, 0);
      assert.equal((await users.findOne({ _id: legacy.insertedIds[0] })).phone, '+919876512349');
    } finally { rmSync(resolutionDirectory, { recursive: true, force: true }); }
    await users.deleteMany({ _id: { $in: Object.values(legacy.insertedIds) } });
    let alice = await User.create({ name: 'Alice', email: 'alice@example.test', phone: '+91 (98765) 43210', passwordHash: 'test-hash', role: 'sales' });
    assert.equal(alice.phone, '+919876543210');
    await assert.rejects(User.create({ name: 'Duplicate', email: 'duplicate@example.test', phone: '91-98765-43210', passwordHash: 'test-hash' }), { code: 11000 });

    const root = new mongoose.Types.ObjectId();
    const people = Array.from({ length: 1051 }, (_, i) => ({ _id: new mongoose.Types.ObjectId(), name: `Person ${String(i).padStart(4, '0')}`, email: `person${i}@example.test`, phone: `+91${String(8000000000 + i)}`, passwordHash: 'test-hash', role: 'sales', status: 'active', reportingTo: [root] }));
    await users.insertMany(people);
    await Task.collection.insertOne({ _id: new mongoose.Types.ObjectId(), assignee: people[1050]._id, status: 'Done', createdAt: new Date('2026-11-02T00:00:00Z'), dueDate: new Date('2026-11-10T00:00:00Z'), completedAt: new Date('2026-11-09T00:00:00Z') });
    const response = () => ({ statusCode: 200, json(body) { this.body = body; return this; }, status(code) { this.statusCode = code; return this; } });
    const first = response();
    await listTaskLeaderboard({ user: { _id: root, role: 'manager' }, query: { month: '2026-11', level: 'individual', page: '1' } }, first);
    assert.equal(first.body.meta.total, 1051);
    assert.equal(String(first.body.data[0].user._id), String(people[1050]._id));
    assert.equal(first.body.data[0].onTime, 1);
    const last = response();
    await listTaskLeaderboard({ user: { _id: root, role: 'manager' }, query: { month: '2026-11', level: 'individual', page: '22' } }, last);
    assert.equal(last.body.data[0].rank, 1051);

    await AuditLog.init();
    const admin = { _id: new mongoose.Types.ObjectId(), role: 'admin' };
    const changed = response();
    await updateUser({ user: admin, params: { id: String(alice._id) }, body: { email: 'updated@example.test' } }, changed);
    assert.equal(changed.statusCode, 200);
    assert.equal(await AuditLog.countDocuments({ entityId: alice._id, action: 'login-details-changed' }), 1);
    const originalDelete = PasswordResetOtp.deleteMany;
    PasswordResetOtp.deleteMany = async () => { throw new Error('simulated reset cleanup failure'); };
    try {
      await assert.rejects(updateUser({ user: admin, params: { id: String(alice._id) }, body: { email: 'rollback@example.test' } }, response()), /simulated reset cleanup failure/);
    } finally { PasswordResetOtp.deleteMany = originalDelete; }
    alice = await User.findById(alice._id).select('+sessionVersion');
    assert.equal(alice.email, 'updated@example.test');
    assert.equal(await AuditLog.countDocuments({ entityId: alice._id, action: 'login-details-changed' }), 1);

    const request = { get: () => 'test', ip: '127.0.0.1' };
    const firstDevice = await createSession(alice, request);
    const secondDevice = await createSession(alice, request);
    const rotated = await rotateSession(firstDevice.refreshToken, request);
    assert.ok(rotated);
    assert.equal(await rotateSession(firstDevice.refreshToken, request), null);
    assert.equal(await isAccessTokenBlocked(verifyAccessToken(rotated.accessToken)), true);
    assert.equal(await isAccessTokenBlocked(verifyAccessToken(secondDevice.accessToken)), false);
    assert.ok(await rotateSession(secondDevice.refreshToken, request));
    const racingDevice = await createSession(alice, request);
    const race = await Promise.all([rotateSession(racingDevice.refreshToken, request), rotateSession(racingDevice.refreshToken, request)]);
    assert.ok(race.some((result) => result === null));
    for (const result of race.filter(Boolean)) assert.equal(await isAccessTokenBlocked(verifyAccessToken(result.accessToken)), true);

    const legacyExpiry = new Date(Date.now() + 60000);
    const legacyRoot = new mongoose.Types.ObjectId();
    await AuthSession.collection.insertMany([
      { _id: legacyRoot, user: alice._id, sessionVersion: alice.sessionVersion, tokenHash: hashRefreshToken('legacy-old'), accessTokenJti: 'legacy-old-jti', expiresAt: legacyExpiry, revokedAt: new Date(), replacedBy: hashRefreshToken('legacy-current') },
      { user: alice._id, sessionVersion: alice.sessionVersion, tokenHash: hashRefreshToken('legacy-current'), accessTokenJti: 'legacy-current-jti', expiresAt: legacyExpiry },
    ]);
    const legacyRotated = await rotateSession('legacy-current', request);
    assert.ok(legacyRotated);
    assert.equal(verifyAccessToken(legacyRotated.accessToken).familyId, String(legacyRoot));
    assert.equal(await rotateSession('legacy-old', request), null);
    assert.equal(await isAccessTokenBlocked(verifyAccessToken(legacyRotated.accessToken)), true);
  } finally {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
