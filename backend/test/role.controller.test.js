import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { deleteRole, updateRole } from '../src/controllers/role.controller.js';
import { Role } from '../src/models/role.model.js';
import { User } from '../src/models/user.model.js';

const originalFindById = Role.findById;
const originalExists = User.exists;

function res() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
    end() {
      return this;
    },
  };
}

afterEach(() => {
  Role.findById = originalFindById;
  User.exists = originalExists;
});

test('updates a custom account type label', async () => {
  const role = {
    _id: 'role-1',
    name: 'dispatch',
    label: 'Dispatch',
    system: false,
    save: async () => role,
  };
  Role.findById = async () => role;

  const response = res();
  await updateRole({ params: { id: 'role-1' }, body: { label: 'Dispatch Team' } }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.data.label, 'Dispatch Team');
});

test('does not delete an account type assigned to users', async () => {
  Role.findById = async () => ({ _id: 'role-1', name: 'dispatch', system: false });
  User.exists = async () => ({ _id: 'user-1' });

  const response = res();
  await deleteRole({ params: { id: 'role-1' } }, response);

  assert.equal(response.statusCode, 409);
  assert.equal(response.body.error.message, 'Reassign users before deleting this account type');
});

test('updates the display label of a built-in account type without changing its role', async () => {
  const role = { _id: 'role-1', name: 'director', system: true, save: async () => {} };
  Role.findById = async () => role;

  const response = res();
  await updateRole({ params: { id: 'role-1' }, body: { label: 'Leadership' } }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(role.label, 'Leadership');
  assert.equal(role.name, 'director');
});

test('does not delete a built-in account type', async () => {
  Role.findById = async () => ({ _id: 'role-1', name: 'director', system: true });
  const response = res();
  await deleteRole({ params: { id: 'role-1' } }, response);
  assert.equal(response.statusCode, 403);
});
