import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { createDepartment } from '../src/controllers/project.controller.js';
import { Department } from '../src/models/department.model.js';
import { User } from '../src/models/user.model.js';

const originalFind = User.findOne;
const originalCreate = Department.create;
afterEach(() => { User.findOne = originalFind; Department.create = originalCreate; });

function response() {
  return { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}

test('admin can create a department while ordinary users cannot', async () => {
  User.findOne = async () => ({ _id: 'manager-1' });
  Department.create = async (value) => ({ ...value, populate: async () => {} });
  const request = { body: { name: 'Sales', code: 'SALES', manager: 'manager-1' } };
  const admin = response();
  const member = response();
  await createDepartment({ ...request, user: { role: 'admin' } }, admin);
  await createDepartment({ ...request, user: { role: 'sales' } }, member);
  assert.equal(admin.statusCode, 201);
  assert.equal(member.statusCode, 403);
});
