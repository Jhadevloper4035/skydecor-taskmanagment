import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { bulkCreateUsers, sendAccountEmails } from '../src/controllers/user.controller.js';
import { User } from '../src/models/user.model.js';
import { Role } from '../src/models/role.model.js';
import { AuditLog } from '../src/models/audit-log.model.js';
import { verifyPassword } from '../src/services/password.service.js';
import { env } from '../src/config/env.js';

const originals = { exists: User.exists, create: User.create, findOne: User.findOne, count: User.countDocuments, roleExists: Role.exists, auditCreate: AuditLog.create };
afterEach(() => { User.exists = originals.exists; User.create = originals.create; User.findOne = originals.findOne; User.countDocuments = originals.count; Role.exists = originals.roleExists; AuditLog.create = originals.auditCreate; });
function response() { return { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } }; }

test('bulk operations reject non-admin users', async () => {
  for (const handler of [bulkCreateUsers, sendAccountEmails]) {
    const res = response();
    await handler({ user: { role: 'sales' }, body: {} }, res);
    assert.equal(res.statusCode, 403);
  }
});

test('bulk user creation is unavailable in production', async () => {
  const previous = env.isProduction;
  env.isProduction = true;
  try {
    const res = response();
    await bulkCreateUsers({ user: { role: 'admin' }, body: { users: [{ name: 'Person' }] } }, res);
    assert.equal(res.statusCode, 404);
  } finally {
    env.isProduction = previous;
  }
});

test('bulk import creates valid rows with random hashed credentials and reports invalid rows', async () => {
  let saved;
  User.exists = async () => null;
  Role.exists = async ({ name }) => name === 'director';
  User.create = async (data) => { saved = data; return { _id: 'created', ...data }; };
  AuditLog.create = async () => ({});
  const res = response();
  await bulkCreateUsers({ user: { _id: 'admin', role: 'admin' }, body: { users: [
    { name: 'Person', email: 'person@example.com', phone: '9876543210', role: 'director' },
    { name: 'Other', email: 'other@example.com', phone: '9876543211', role: 'admin' },
  ] } }, res);
  assert.deepEqual(res.body.data.map((result) => result.status), ['created', 'failed']);
  assert.match(saved.passwordHash, /^scrypt:/);
  assert.equal(await verifyPassword('password', saved.passwordHash), false);
  assert.equal(res.body.data[1].row, 3);
});

test('bulk import creates reporting hierarchy in order regardless of CSV order', async () => {
  const users = [];
  Role.exists = async ({ name }) => ['director', 'manager', 'team-lead', 'sales'].includes(name);
  User.countDocuments = async () => 0;
  User.findOne = (filter) => {
    const found = users.find((user) => (filter.email ? user.email === filter.email : String(user._id) === String(filter._id)) && (!filter.role || user.role === filter.role) && user.status === filter.status) || null;
    return { select: async () => found, then: (resolve) => resolve(found) };
  };
  User.create = async (data) => { const user = { ...data, _id: `user-${users.length + 1}` }; users.push(user); return user; };
  AuditLog.create = async () => ({});
  const rows = [
    { name: 'Member', email: 'member@example.com', phone: '9876543201', role: 'sales', managerEmail: 'lead@example.com' },
    { name: 'Lead', email: 'lead@example.com', phone: '9876543202', role: 'team-lead', managerEmail: 'manager@example.com' },
    { name: 'Manager', email: 'manager@example.com', phone: '9876543203', role: 'manager', managerEmail: 'director@example.com' },
    { name: 'Director', email: 'director@example.com', phone: '9876543204', role: 'director' },
    { name: 'Missing lead', email: 'missing@example.com', phone: '9876543205', role: 'sales' },
    { name: 'Wrong lead', email: 'wrong@example.com', phone: '9876543206', role: 'sales', managerEmail: 'director@example.com' },
  ];
  const result = response();
  await bulkCreateUsers({ user: { _id: 'admin', role: 'admin' }, body: { users: rows } }, result);
  assert.deepEqual(users.map((user) => user.role), ['director', 'manager', 'team-lead', 'sales']);
  assert.deepEqual(users.slice(1).map((user) => String(user.manager)), users.slice(0, 3).map((user) => String(user._id)));
  assert.deepEqual(result.body.data.map((item) => item.row), [2, 3, 4, 5, 6, 7]);
  assert.deepEqual(result.body.data.map((item) => item.status), ['created', 'created', 'created', 'created', 'failed', 'failed']);
  assert.match(result.body.data[4].message, /team lead/i);
  assert.match(result.body.data[5].message, /team lead/i);
});

test('bulk import rejects empty and oversized requests', async () => {
  for (const users of [[], Array.from({ length: 101 }, () => ({}))]) {
    const res = response();
    await bulkCreateUsers({ user: { role: 'admin' }, body: { users } }, res);
    assert.equal(res.statusCode, 400);
  }
});
