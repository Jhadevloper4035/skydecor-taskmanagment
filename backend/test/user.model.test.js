import assert from 'node:assert/strict';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { USER_ROLES, USER_STATUSES, User } from '../src/models/user.model.js';

test('user defaults to sales role', () => {
  const user = new User({
    name: 'Asha',
    email: 'asha@example.com',
    phone: '9876543210',
    passwordHash: 'scrypt:salt:hash',
  });

  assert.equal(user.role, 'sales');
  assert.equal(user.status, 'active');
  assert.equal(user.timezone, 'UTC');
  assert.equal(user.notificationPreferences.inApp, true);
  assert.equal(user.notificationPreferences.morningSummary.time, '08:00');
});

test('user role accepts seeded and custom roles', async () => {
  assert.deepEqual(USER_ROLES, ['superadmin', 'admin', 'manager', 'team-lead', 'director', 'sales', 'procurement', 'manufacturing', 'production', 'digital', 'audit']);
  assert.deepEqual(USER_STATUSES, ['active', 'inactive', 'invited', 'suspended']);
  await new User({
    name: 'Asha',
    email: 'asha@example.com',
    phone: '9876543210',
    passwordHash: 'scrypt:salt:hash',
    role: 'dispatch',
  }).validate();
});

test('user requires a valid timezone and morning summary time', async () => {
  await new User({
    name: 'Asha',
    email: 'asha@example.com',
    phone: '9876543210',
    passwordHash: 'scrypt:salt:hash',
    timezone: 'Asia/Kolkata',
    notificationPreferences: { morningSummary: { time: '08:30' } },
  }).validate();

  await assert.rejects(
    () => new User({
      name: 'Asha',
      email: 'asha@example.com',
      phone: '9876543210',
      passwordHash: 'scrypt:salt:hash',
      timezone: 'Mars/Base',
    }).validate(),
    /Invalid timezone/,
  );

  await assert.rejects(
    () => new User({
      name: 'Asha',
      email: 'asha@example.com',
      phone: '9876543210',
      passwordHash: 'scrypt:salt:hash',
      notificationPreferences: { morningSummary: { time: '25:00' } },
    }).validate(),
    /Path `notificationPreferences.morningSummary.time` is invalid/,
  );
});

test('user json never includes password hash', () => {
  const user = new User({
    name: 'Asha',
    email: 'asha@example.com',
    phone: '9876543210',
    passwordHash: 'scrypt:salt:hash',
  });

  assert.equal(user.toJSON().passwordHash, undefined);
});

test('manager can retain additional director relationships', async () => {
  const primaryDirector = new mongoose.Types.ObjectId();
  const additionalDirector = new mongoose.Types.ObjectId();
  const manager = new User({
    name: 'Asha',
    email: 'asha@example.com',
    phone: '9876543210',
    passwordHash: 'scrypt:salt:hash',
    role: 'manager',
    manager: primaryDirector,
    additionalDirectors: [additionalDirector],
  });

  await manager.validate();
  assert.deepEqual(manager.additionalDirectors.map(String), [String(additionalDirector)]);
});

test.after(async () => {
  await mongoose.disconnect();
});
