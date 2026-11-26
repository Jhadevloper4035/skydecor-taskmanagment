import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { bulkCreateUsers, sendAccountEmails } from '../src/controllers/user.controller.js';
import { User } from '../src/models/user.model.js';
import { Role } from '../src/models/role.model.js';
import { AuditLog } from '../src/models/audit-log.model.js';
import { verifyPassword } from '../src/services/password.service.js';

const originals = { exists: User.exists, create: User.create, roleExists: Role.exists, auditCreate: AuditLog.create };
afterEach(() => { User.exists = originals.exists; User.create = originals.create; Role.exists = originals.roleExists; AuditLog.create = originals.auditCreate; });
function response() { return { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } }; }

test('bulk operations reject non-admin users', async () => {
  for (const handler of [bulkCreateUsers, sendAccountEmails]) {
    const res = response();
    await handler({ user: { role: 'sales' }, body: {} }, res);
    assert.equal(res.statusCode, 403);
  }
});

test('bulk import creates valid rows with random hashed credentials and reports invalid rows', async () => {
  let saved;
  User.exists = async () => null;
  Role.exists = async ({ name }) => name === 'sales';
  User.create = async (data) => { saved = data; return { _id: 'created', ...data }; };
  AuditLog.create = async () => ({});
  const res = response();
  await bulkCreateUsers({ user: { _id: 'admin', role: 'admin' }, body: { users: [
    { name: 'Person', email: 'person@example.com', phone: '123456', role: 'sales' },
    { name: 'Other', email: 'other@example.com', phone: '123456', role: 'admin' },
  ] } }, res);
  assert.deepEqual(res.body.data.map((result) => result.status), ['created', 'failed']);
  assert.match(saved.passwordHash, /^scrypt:/);
  assert.equal(await verifyPassword('password', saved.passwordHash), false);
  assert.equal(res.body.data[1].row, 3);
});

test('bulk import rejects empty and oversized requests', async () => {
  for (const users of [[], Array.from({ length: 101 }, () => ({}))]) {
    const res = response();
    await bulkCreateUsers({ user: { role: 'admin' }, body: { users } }, res);
    assert.equal(res.statusCode, 400);
  }
});
