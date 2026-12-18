import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { createUser, getUser, listHierarchyUsers, listUsers, updateUser } from '../src/controllers/user.controller.js';
import { User } from '../src/models/user.model.js';
import { Role } from '../src/models/role.model.js';
import { Department } from '../src/models/department.model.js';
import { AuditLog } from '../src/models/audit-log.model.js';
import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import { descendantIds } from '../src/services/hierarchy.service.js';
import { verifyPassword } from '../src/services/password.service.js';

const originalEmailEnabled = env.email.enabled;
before(() => { env.email.enabled = false; });
after(() => { env.email.enabled = originalEmailEnabled; });

const originalExists = User.exists;
const originalRoleExists = Role.exists;
const originalFind = User.find;
const originalFindById = User.findById;
const originalFindByIdAndUpdate = User.findByIdAndUpdate;
const originalFindOneAndUpdate = User.findOneAndUpdate;
const originalCreate = User.create;
const originalFindOne = User.findOne;
const originalCountDocuments = User.countDocuments;
const originalDepartmentExists = Department.exists;
const originalAuditCreate = AuditLog.create;
const originalCreateIndex = User.collection.createIndex;
const originalTransaction = mongoose.connection.transaction;
beforeEach(() => { User.findOneAndUpdate = async (filter, update, options) => User.findByIdAndUpdate(filter._id, update, options); mongoose.connection.transaction = async (fn) => fn({}); Role.exists = async ({ name }) => ['admin', 'director', 'manager', 'team-lead', 'sales'].includes(name); });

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
  };
}

function directReportQuery(userId) {
  return {
    status: 'active',
    role: { $nin: ['admin'] },
    $or: [
      { reportingTo: userId },
      { reportingTo: { $exists: false }, manager: userId },
      { reportingTo: { $exists: false }, additionalDirectors: userId },
    ],
  };
}

afterEach(() => {
  User.exists = originalExists;
  Role.exists = originalRoleExists;
  User.find = originalFind;
  User.findById = originalFindById;
  User.findByIdAndUpdate = originalFindByIdAndUpdate;
  User.findOneAndUpdate = originalFindOneAndUpdate;
  User.create = originalCreate;
  User.findOne = originalFindOne;
  User.countDocuments = originalCountDocuments;
  Department.exists = originalDepartmentExists;
  AuditLog.create = originalAuditCreate;
  User.collection.createIndex = originalCreateIndex;
  mongoose.connection.transaction = originalTransaction;
});

test('managers cannot change subordinate login details', async () => {
  User.findById = async () => ({ _id: 'lead-1', role: 'team-lead', email: 'user@example.com', phone: '123456' });
  for (const body of [{ email: 'other@example.com' }, { phone: '654321' }]) {
    const response = res();
    await updateUser({ user: { _id: 'manager-1', role: 'manager' }, params: { id: 'lead-1' }, body }, response);
    assert.equal(response.statusCode, 403);
  }
});

test('unchanged login details are not written over a concurrent admin change', async () => {
  const current = { _id: 'lead-1', role: 'team-lead', manager: 'manager-1', email: 'old@example.com', phone: '123456', status: 'active' };
  User.findById = async () => ({ ...current });
  let saved;
  User.findByIdAndUpdate = async (_id, update) => { saved = { ...current, email: 'new@example.com', phone: '654321', ...update }; return saved; };
  const response = res();
  await updateUser({ user: { _id: 'manager-1', role: 'manager' }, params: { id: 'lead-1' }, body: { name: 'Updated', email: current.email, phone: current.phone } }, response);
  assert.equal(response.statusCode, 200);
  assert.equal(saved.email, 'new@example.com');
  assert.equal(saved.phone, '654321');
});

test('superadmin can update user details and department like admin', async () => {
  const userId = new mongoose.Types.ObjectId();
  const department = String(new mongoose.Types.ObjectId());
  User.findById = async () => ({ _id: userId, role: 'sales', email: 'old@example.com', phone: '123456', status: 'active' });
  Department.exists = async () => true;
  User.findByIdAndUpdate = async (_id, update) => ({ _id: userId, ...update });
  AuditLog.create = async (entries) => entries;
  const response = res();
  await updateUser({ user: { _id: new mongoose.Types.ObjectId(), role: 'superadmin' }, params: { id: String(userId) }, body: { name: 'Updated', department } }, response);
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.data.name, 'Updated');
  assert.equal(response.body.data.department, department);
});

test('user creation accepts database account types and rejects unknown or invalid values', async () => {
  Role.exists = async ({ name }) => name === 'dispatch';
  User.create = async (data) => ({ _id: new mongoose.Types.ObjectId(), ...data });
  const request = { user: { _id: new mongoose.Types.ObjectId(), role: 'admin' }, body: { name: 'Person', email: 'person@example.com', phone: '123456', role: 'dispatch', status: 'active' } };
  const created = res();
  await createUser(request, created);
  assert.equal(created.statusCode, 201);
  assert.equal(created.body.data.role, 'dispatch');
  for (const role of ['unknown', { $ne: 'admin' }]) {
    const invalid = res();
    await createUser({ ...request, body: { ...request.body, role } }, invalid);
    assert.equal(invalid.statusCode, 400);
  }
});

test('user updates accept only existing account types while preserving existing legacy roles', async () => {
  const userId = new mongoose.Types.ObjectId();
  User.findById = async () => ({ _id: userId, role: 'legacy', email: 'person@example.com', phone: '123456', status: 'active' });
  User.findByIdAndUpdate = async (_id, update) => ({ _id: userId, ...update });
  AuditLog.create = async (entries) => entries;
  Role.exists = async ({ name }) => name === 'dispatch';
  const request = { user: { _id: new mongoose.Types.ObjectId(), role: 'admin' }, params: { id: String(userId) } };
  const updated = res();
  await updateUser({ ...request, body: { role: 'dispatch' } }, updated);
  assert.equal(updated.statusCode, 200);
  assert.equal(updated.body.data.role, 'dispatch');
  for (const role of ['unknown', { $ne: 'admin' }]) {
    const invalid = res();
    await updateUser({ ...request, body: { role } }, invalid);
    assert.equal(invalid.statusCode, 400);
  }
  const unchanged = res();
  await updateUser({ ...request, body: { name: 'Updated', role: 'legacy' } }, unchanged);
  assert.equal(unchanged.statusCode, 200);
});

test('superadmin can create an admin only if one does not already exist', async () => {
  const actor = new mongoose.Types.ObjectId();
  User.exists = async () => null;
  User.collection.createIndex = async (_keys, options) => assert.deepEqual(options.partialFilterExpression, { role: 'admin' });
  AuditLog.create = async () => ({});
  User.create = async (data) => ({ _id: new mongoose.Types.ObjectId(), ...data });
  const request = { user: { _id: actor, role: 'superadmin' }, body: { name: 'Admin', email: 'admin@example.com', phone: '123456', role: 'admin', status: 'active' } };
  const created = res();
  await createUser(request, created);
  assert.equal(created.statusCode, 201);
  assert.equal(created.body.data.role, 'admin');
  User.exists = async () => ({ _id: new mongoose.Types.ObjectId() });
  const duplicate = res();
  await createUser(request, duplicate);
  assert.equal(duplicate.statusCode, 400);
});

test('superadmin can create directors and assign departments to other users', async () => {
  const department = String(new mongoose.Types.ObjectId());
  Department.exists = async () => true;
  AuditLog.create = async () => ({});
  User.create = async (data) => ({ _id: new mongoose.Types.ObjectId(), ...data });
  const request = { user: { _id: new mongoose.Types.ObjectId(), role: 'superadmin' }, body: { name: 'Person', email: 'person@example.com', phone: '123456', role: 'sales', department } };
  const member = res();
  await createUser(request, member);
  assert.equal(member.statusCode, 201);
  assert.equal(member.body.data.department, department);
  const director = res();
  await createUser({ ...request, body: { ...request.body, role: 'director', department: null } }, director);
  assert.equal(director.statusCode, 201);
  const reportingId = new mongoose.Types.ObjectId();
  User.findOne = async () => ({ _id: reportingId });
  User.countDocuments = async () => 0;
  for (const role of ['manager', 'team-lead', 'sales']) {
    const result = res();
    await createUser({ ...request, body: { ...request.body, role, manager: String(reportingId) } }, result);
    assert.equal(result.statusCode, 201, role);
  }
});

test('only admins can assign or clear an active department', async () => {
  const actor = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  const department = String(new mongoose.Types.ObjectId());
  let user = { _id: userId, role: 'sales', department: null, additionalDirectors: [], reportingTo: [] };
  let saved;
  const audits = [];
  User.findById = async () => user;
  Department.exists = async (filter) => filter._id === department && filter.status === 'active';
  User.findByIdAndUpdate = async (_id, update) => { saved = update; user = { ...user, ...update }; return user; };
  AuditLog.create = async (entry) => { audits.push(...(Array.isArray(entry) ? entry : [entry])); return Array.isArray(entry) ? entry : [entry]; };
  const request = { user: { _id: actor, role: 'admin' }, params: { id: String(userId) } };

  const denied = res();
  await updateUser({ ...request, user: { _id: actor, role: 'manager' }, body: { department } }, denied);
  assert.equal(denied.statusCode, 403);
  for (const value of ['invalid', String(new mongoose.Types.ObjectId())]) {
    const invalid = res();
    await updateUser({ ...request, body: { department: value } }, invalid);
    assert.equal(invalid.statusCode, 400);
  }
  assert.equal(saved, undefined);
  const assigned = res();
  await updateUser({ ...request, body: { department } }, assigned);
  assert.equal(assigned.statusCode, 200);
  assert.equal(saved.department, department);
  const cleared = res();
  await updateUser({ ...request, body: { department: null } }, cleared);
  assert.equal(cleared.statusCode, 200);
  assert.equal(saved.department, null);
  assert.deepEqual(audits.map((entry) => entry.action), ['department-changed', 'department-changed']);
});

test('user creation validates department assignment before creating an account', async () => {
  const department = String(new mongoose.Types.ObjectId());
  Department.exists = async (filter) => filter._id === department && filter.status === 'active';
  const body = { name: 'Member', email: 'member@example.com', phone: '1234567890', password: 'password123', role: 'sales', department: 'invalid' };
  const invalid = res();
  await createUser({ user: { role: 'admin' }, body }, invalid);
  assert.equal(invalid.statusCode, 400);
  const denied = res();
  await createUser({ user: { role: 'manager' }, body: { ...body, department } }, denied);
  assert.equal(denied.statusCode, 403);
});

test('directors cannot be assigned a department or promoted while retaining one', async () => {
  const department = String(new mongoose.Types.ObjectId());
  const actor = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  Department.exists = async () => true;
  const create = res();
  await createUser({ user: { _id: actor, role: 'admin' }, body: { name: 'Director', email: 'director@example.com', phone: '123456', role: 'director', department } }, create);
  assert.equal(create.statusCode, 400);
  User.findById = async () => ({ _id: userId, role: 'director', department: null, additionalDirectors: [], reportingTo: [] });
  const assign = res();
  await updateUser({ user: { _id: actor, role: 'admin' }, params: { id: String(userId) }, body: { department } }, assign);
  assert.equal(assign.statusCode, 400);
  User.findById = async () => ({ _id: userId, role: 'sales', department, additionalDirectors: [], reportingTo: [] });
  const promote = res();
  await updateUser({ user: { _id: actor, role: 'admin' }, params: { id: String(userId) }, body: { role: 'director' } }, promote);
  assert.equal(promote.statusCode, 400);
  assert.match(promote.body.error.message, /clear the department/i);
});

test('cannot create a second admin user', async () => {
  User.exists = async () => ({ _id: 'admin-1' });

  const response = res();
  await createUser(
    {
      body: {
        name: 'Second Admin',
        email: 'admin2@example.com',
        phone: '9876543210',
        password: 'secret-password',
        role: 'admin',
      },
    },
    response,
  );

  assert.equal(response.statusCode, 400);
  assert.equal(response.body.error.message, 'Only one admin is allowed');
});

test('user creation requires mobile number', async () => {
  const response = res();
  await createUser(
    {
      body: {
        name: 'Sales User',
        email: 'sales@example.com',
        password: 'secret-password',
        role: 'sales',
      },
    },
    response,
  );

  assert.equal(response.statusCode, 400);
  assert.equal(response.body.error.message, 'Mobile number is required');
});

test('user creation without a password stores an unknown credential and reports when email is unavailable', async () => {
  let saved;
  User.create = async (data) => { saved = data; return { ...data, status: 'active' }; };
  const response = res();
  await createUser({ user: { role: 'admin' }, body: { name: 'Person', email: 'person@example.com', phone: '1234567890', role: 'director' } }, response);
  assert.equal(response.statusCode, 201);
  assert.equal(await verifyPassword('', saved.passwordHash), false);
  assert.equal(response.body.meta.welcomeEmailQueued, false);
});

test('user creation ignores a supplied password', async () => {
  let saved;
  User.create = async (data) => { saved = data; return { ...data, status: 'active' }; };
  const response = res();
  await createUser({ user: { role: 'admin' }, body: { name: 'Person', email: 'person@example.com', phone: '1234567890', role: 'director', password: 'supplied-password' } }, response);
  assert.equal(response.statusCode, 201);
  assert.equal(await verifyPassword('supplied-password', saved.passwordHash), false);
});

test('cannot promote a user into a second admin', async () => {
  User.findById = async () => ({ _id: 'sales-1', role: 'sales' });
  User.exists = async () => ({ _id: 'superadmin-1' });

  const response = res();
  await updateUser(
    {
      params: { id: 'sales-1' },
      body: { role: 'admin' },
    },
    response,
  );

  assert.equal(response.statusCode, 400);
  assert.equal(response.body.error.message, 'Only one admin is allowed');
});

test('cannot demote the only admin', async () => {
  User.findById = async () => ({ _id: 'superadmin-1', role: 'admin' });
  User.exists = async () => null;

  const response = res();
  await updateUser(
    {
      params: { id: 'superadmin-1' },
      body: { role: 'sales' },
    },
    response,
  );

  assert.equal(response.statusCode, 400);
  assert.equal(response.body.error.message, 'One admin is required');
});

test('admin lists users with bounded pagination and a stable order', async () => {
  let filter;
  let sort;
  let skip;
  let limit;
  User.find = (value) => {
    filter = value;
    return {
      sort(value) {
        sort = value;
        return this;
      },
      skip(value) {
        skip = value;
        return this;
      },
      limit(value) {
        limit = value;
        return Promise.resolve([{ _id: 'older-user' }]);
      },
    };
  };
  User.countDocuments = async () => 75;

  const response = res();
  await listUsers({ user: { role: 'admin' }, query: { page: '2', limit: '50' } }, response);

  assert.deepEqual(filter, {});
  assert.deepEqual(sort, { createdAt: -1, _id: -1 });
  assert.equal(skip, 50);
  assert.equal(limit, 50);
  assert.deepEqual(response.body, { data: [{ _id: 'older-user' }], meta: { page: 2, limit: 50, total: 75 } });
});

test('user pagination rejects invalid values', async () => {
  for (const query of [{ page: '0' }, { page: '1.5' }, { limit: '101' }, { limit: '-1' }]) {
    const response = res();
    await listUsers({ user: { role: 'admin' }, query }, response);
    assert.equal(response.statusCode, 400);
  }
});

test('admin hierarchy excludes inactive users', async () => {
  let filter;
  User.find = (value) => {
    filter = value;
    return {
      select() {
        return this;
      },
      limit() {
        return Promise.resolve([]);
      },
    };
  };

  const response = res();
  await listHierarchyUsers({ user: { role: 'admin' } }, response);

  assert.deepEqual(filter, { role: { $nin: ['admin'] }, status: 'active' });
  assert.deepEqual(response.body.data, []);
});

test('manager hierarchy includes every configured descendant', async () => {
  const queries = [];
  User.find = (filter) => {
    if (filter._id) {
      return { select() { return this; }, limit() { return Promise.resolve([{ _id: 'lead-1' }, { _id: 'lead-2' }, { _id: 'member-1' }]); } };
    }
    queries.push(filter);
    const parentId = filter.$or[0].reportingTo;
    const users = parentId === 'manager-1'
      ? [{ _id: 'lead-1' }, { _id: 'lead-2' }]
      : parentId === 'lead-1'
        ? [{ _id: 'member-1' }]
        : [];
    return {
      select() {
        return this;
      },
      limit() { return Promise.resolve(users); },
    };
  };

  const response = res();
  const manager = { _id: 'manager-1', role: 'manager', name: 'Manager' };
  await listHierarchyUsers({ user: manager }, response);

  assert.deepEqual(queries, [directReportQuery('manager-1'), directReportQuery('lead-1'), directReportQuery('lead-2'), directReportQuery('member-1')]);
  assert.deepEqual(response.body.data.map((user) => user._id), ['manager-1', 'lead-1', 'lead-2', 'member-1']);
});

test('director hierarchy includes every configured descendant', async () => {
  const queries = [];
  User.find = (filter) => {
    if (filter._id) {
      return { select() { return this; }, limit() { return Promise.resolve([{ _id: 'manager-1' }, { _id: 'lead-1' }, { _id: 'member-1' }]); } };
    }
    queries.push(filter);
    const parentId = filter.$or[0].reportingTo;
    const users = parentId === 'director-1'
      ? [{ _id: 'manager-1' }]
      : parentId === 'manager-1'
        ? [{ _id: 'lead-1' }]
        : parentId === 'lead-1'
          ? [{ _id: 'member-1' }]
          : [];
    return {
      select() {
        return this;
      },
      limit() { return Promise.resolve(users); },
    };
  };

  const response = res();
  const director = { _id: 'director-1', role: 'director', name: 'Director' };
  await listHierarchyUsers({ user: director }, response);

  assert.deepEqual(queries, [directReportQuery('director-1'), directReportQuery('manager-1'), directReportQuery('lead-1'), directReportQuery('member-1')]);
  assert.deepEqual(response.body.data.map((user) => user._id), ['director-1', 'manager-1', 'lead-1', 'member-1']);
});

test('team lead hierarchy includes configured descendants', async () => {
  const queries = [];
  User.find = (filter) => {
    if (filter._id) {
      return { select() { return this; }, limit() { return Promise.resolve([{ _id: 'member-1' }]); } };
    }
    queries.push(filter);
    return {
      select() {
        return this;
      },
      limit() { return Promise.resolve(filter.$or[0].reportingTo === 'lead-1' ? [{ _id: 'member-1' }] : []); },
    };
  };

  const response = res();
  const teamLead = { _id: 'lead-1', role: 'team-lead', name: 'Team Lead' };
  await listHierarchyUsers({ user: teamLead }, response);

  assert.deepEqual(queries, [directReportQuery('lead-1'), directReportQuery('member-1')]);
  assert.deepEqual(response.body.data.map((user) => user._id), ['lead-1', 'member-1']);
});

test('team lead lists every configured descendant', async () => {
  const queries = [];
  User.find = (filter) => {
    if (filter._id) {
      return { sort() { return this; }, limit() { return Promise.resolve([{ _id: 'member-1' }]); } };
    }
    queries.push(filter);
    return {
      select() { return this; },
      limit() { return Promise.resolve(filter.$or[0].reportingTo === 'lead-1' ? [{ _id: 'member-1' }] : []); },
      sort() {
        return this;
      },
    };
  };

  const response = res();
  await listUsers({ user: { _id: 'lead-1', role: 'team-lead' } }, response);

  assert.deepEqual(queries, [directReportQuery('lead-1'), directReportQuery('member-1')]);
  assert.deepEqual(response.body.data.map((user) => user._id), ['member-1']);
});

test('manager cannot create users', async () => {
  const response = res();
  await createUser(
    {
      user: { _id: 'manager-1', role: 'manager' },
      body: { name: 'New Lead', email: 'lead@example.com', phone: '9876543210', password: 'secret-password', role: 'team-lead' },
    },
    response,
  );

  assert.equal(response.statusCode, 403);
  assert.equal(response.body.error.message, 'Only administrators can create users');
});

test('director cannot create users', async () => {
  const response = res();
  await createUser(
    {
      user: { _id: 'director-1', role: 'director' },
      body: { name: 'New Manager', email: 'manager@example.com', phone: '9876543210', password: 'secret-password', role: 'manager' },
    },
    response,
  );

  assert.equal(response.statusCode, 403);
  assert.equal(response.body.error.message, 'Only administrators can create users');
});

test('cannot add another director while reporting relationships exist', async () => {
  User.findById = async () => ({ _id: 'manager-1', role: 'manager', manager: 'director-1', additionalDirectors: [], reportingTo: ['director-1', 'other-parent'] });
  User.findOne = async (filter) => ({ _id: filter._id, role: 'director', status: 'active' });
  User.countDocuments = async () => 0;
  User.find = () => ({
    select() {
      return Promise.resolve([{ _id: 'director-2' }]);
    },
  });
  User.findByIdAndUpdate = async (_id, update) => ({ _id, ...update });

  const response = res();
  await updateUser(
    {
      user: { _id: 'superadmin-1', role: 'admin' },
      params: { id: 'manager-1' },
      body: { additionalDirectors: ['director-2'] },
    },
    response,
  );

  assert.equal(response.statusCode, 400);
  assert.match(response.body.error.message, /only one person/i);
});

test('changing a primary manager cannot retain other reporting people', async () => {
  let saved;
  User.findById = async () => ({ _id: 'manager-1', role: 'manager', manager: 'director-1', additionalDirectors: ['director-2'], reportingTo: ['director-1', 'director-2', 'other-parent'] });
  User.findOne = async (filter) => ({ _id: filter._id, role: 'director', status: 'active' });
  User.countDocuments = async () => 0;
  User.find = () => ({ select: async () => [{ _id: 'director-2' }] });
  User.findByIdAndUpdate = async (_id, update) => { saved = update; return { _id, ...update }; };
  const response = res();
  await updateUser({ user: { _id: 'admin-1', role: 'admin' }, params: { id: 'manager-1' }, body: { manager: 'director-3' } }, response);
  assert.equal(response.statusCode, 400);
  assert.equal(saved, undefined);
});

test('removing an additional director preserves the primary and unrelated parents', async () => {
  let saved;
  User.findById = async () => ({ _id: 'manager-1', role: 'manager', manager: 'director-1', additionalDirectors: ['director-2'], reportingTo: ['director-1', 'director-2', 'other-parent'] });
  User.findByIdAndUpdate = async (_id, update) => { saved = update; return { _id, ...update }; };
  const response = res();
  await updateUser({ user: { _id: 'admin-1', role: 'admin' }, params: { id: 'manager-1' }, body: { additionalDirectors: [] } }, response);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(saved.reportingTo, ['director-1', 'other-parent']);
});

test('administrator cannot assign multiple reporting relationships', async () => {
  let savedUpdate;
  User.findById = async () => ({ _id: 'employee-1', role: 'sales', reportingTo: [] });
  User.find = (filter) => {
    const users = filter._id ? [{ _id: 'director-1' }, { _id: 'manager-1' }] : [];
    return { select() { return this; }, limit() { return Promise.resolve(users); } };
  };
  User.findByIdAndUpdate = async (_id, update) => {
    savedUpdate = update;
    return { _id, ...update };
  };

  const response = res();
  await updateUser(
    {
      user: { _id: 'admin-1', role: 'admin' },
      params: { id: 'employee-1' },
      body: { reportingTo: ['director-1', 'manager-1'] },
    },
    response,
  );

  assert.equal(response.statusCode, 400);
  assert.equal(savedUpdate, undefined);
});

test('director cannot create a team lead directly', async () => {
  const response = res();
  await createUser(
    {
      user: { _id: 'director-1', role: 'director' },
      body: { name: 'New Lead', email: 'lead@example.com', phone: '9876543210', password: 'secret-password', role: 'team-lead' },
    },
    response,
  );

  assert.equal(response.statusCode, 403);
  assert.equal(response.body.error.message, 'Only administrators can create users');
});

test('promotion can replace the primary reporting person', async () => {
  AuditLog.create = async () => [{}];
  User.findById = async () => ({ _id: 'lead-1', role: 'team-lead', manager: 'manager-1' });
  User.findOne = async (filter) => ({ _id: filter._id, role: 'director', status: 'active' });
  User.countDocuments = async () => 0;
  User.find = (filter) => ({ select() { return this; }, limit: async () => filter._id ? filter._id.$in.map((_id) => ({ _id })) : [] });
  User.findByIdAndUpdate = async (_id, update) => {
    assert.equal(update.role, 'manager');
    assert.equal(update.manager, 'director-1');
    return { _id, ...update };
  };

  const response = res();
  await updateUser(
    { user: { _id: 'director-1', role: 'director' }, params: { id: 'lead-1' }, body: { role: 'manager' } },
    response,
  );

  assert.equal(response.statusCode, 200);
});

test('director can update a team lead under one of their managers', async () => {
  let scopeQuery;
  User.findById = async () => ({ _id: 'lead-1', role: 'team-lead', manager: 'manager-1' });
  User.findOne = async (filter) => {
    scopeQuery = filter;
    return { _id: 'manager-1', role: 'manager', manager: 'director-1' };
  };
  User.findByIdAndUpdate = async (_id, update) => ({ _id, role: 'team-lead', manager: 'manager-1', ...update });

  const response = res();
  await updateUser(
    { user: { _id: 'director-1', role: 'director' }, params: { id: 'lead-1' }, body: { name: 'Updated Lead' } },
    response,
  );

  assert.equal(response.statusCode, 200);
  assert.deepEqual(scopeQuery, {
    _id: 'manager-1',
    role: 'manager',
    $or: [{ manager: 'director-1' }, { additionalDirectors: 'director-1' }],
  });
});

test('manager cannot create team members directly', async () => {
  const response = res();
  await createUser(
    {
      user: { _id: 'manager-1', role: 'manager' },
      body: { name: 'New Member', email: 'member@example.com', phone: '9876543210', password: 'secret-password', role: 'sales' },
    },
    response,
  );

  assert.equal(response.statusCode, 403);
  assert.equal(response.body.error.message, 'Only administrators can create users');
});

test('team lead cannot create users', async () => {
  const response = res();
  await createUser(
    {
      user: { _id: 'lead-1', role: 'team-lead' },
      body: { name: 'New Member', email: 'member@example.com', phone: '9876543210', password: 'secret-password', role: 'sales', manager: 'other-lead' },
    },
    response,
  );

  assert.equal(response.statusCode, 403);
  assert.equal(response.body.error.message, 'Only administrators can create users');
});

test('team lead cannot create another team lead', async () => {
  const response = res();
  await createUser(
    {
      user: { _id: 'lead-1', role: 'team-lead' },
      body: { name: 'New Lead', email: 'lead@example.com', phone: '9876543210', password: 'secret-password', role: 'team-lead' },
    },
    response,
  );

  assert.equal(response.statusCode, 403);
  assert.equal(response.body.error.message, 'Only administrators can create users');
});

test('manager cannot update a member outside their team', async () => {
  User.findById = async () => ({ _id: 'member-1', role: 'sales', manager: 'other-lead' });
  User.findOne = async () => null;

  const response = res();
  await updateUser(
    { user: { _id: 'manager-1', role: 'manager' }, params: { id: 'member-1' }, body: { name: 'Outside Member' } },
    response,
  );

  assert.equal(response.statusCode, 403);
  assert.equal(response.body.error.message, 'Select a team lead from your team');
});

test('director cannot move another director’s manager into their own team', async () => {
  User.findById = async () => ({ _id: 'manager-2', role: 'manager', manager: 'director-2', additionalDirectors: [] });
  User.findByIdAndUpdate = async () => { throw new Error('Unauthorized update was attempted'); };

  const response = res();
  await updateUser({
    user: { _id: 'director-1', role: 'director' },
    params: { id: 'manager-2' },
    body: { role: 'manager', email: 'changed@example.com' },
  }, response);

  assert.equal(response.statusCode, 403);
});

test('manager cannot move another manager’s team lead into their own team', async () => {
  User.findById = async () => ({ _id: 'lead-2', role: 'team-lead', manager: 'manager-2' });
  User.findByIdAndUpdate = async () => { throw new Error('Unauthorized update was attempted'); };

  const response = res();
  await updateUser({
    user: { _id: 'manager-1', role: 'manager' },
    params: { id: 'lead-2' },
    body: { role: 'team-lead', email: 'changed@example.com' },
  }, response);

  assert.equal(response.statusCode, 403);
});

test('directors and managers cannot change privileged accounts by changing their role', async () => {
  for (const actorRole of ['director', 'manager']) {
    for (const targetRole of ['admin', 'superadmin']) {
      User.findById = async () => ({ _id: 'privileged-1', role: targetRole });
      User.findByIdAndUpdate = async () => { throw new Error('Unauthorized update was attempted'); };
      const response = res();
      await updateUser({
        user: { _id: 'actor-1', role: actorRole },
        params: { id: 'privileged-1' },
        body: { role: actorRole === 'director' ? 'manager' : 'team-lead' },
      }, response);
      assert.equal(response.statusCode, 403, `${actorRole} must not update ${targetRole}`);
    }
  }
});

test('manager can update an existing team lead in their own team', async () => {
  User.findById = async () => ({ _id: 'lead-1', role: 'team-lead', manager: 'manager-1' });
  User.findByIdAndUpdate = async (_id, update) => ({ _id, ...update });

  const response = res();
  await updateUser({
    user: { _id: 'manager-1', role: 'manager' },
    params: { id: 'lead-1' },
    body: { name: 'Updated Lead' },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.data.name, 'Updated Lead');
});

test('admin cannot create a second admin', async () => {
  User.exists = async () => ({ _id: 'admin-1' });
  const response = res();
  await createUser(
    {
      user: { role: 'admin' },
      body: {
        name: 'New Admin',
        email: 'admin@example.com',
        phone: '9876543210',
        password: 'secret-password',
        role: 'admin',
      },
    },
    response,
  );

  assert.equal(response.statusCode, 400);
  assert.equal(response.body.error.message, 'Only one admin is allowed');
});

test('admin role restriction also applies to mixed-case input', async () => {
  const response = res();
  await createUser({ user: { role: 'admin' }, body: { name: 'New Admin', email: 'second@example.com', phone: '1234567890', password: 'strong-password', role: ' ADMIN ' } }, response);
  assert.equal(response.statusCode, 400);
  assert.equal(response.body.error.message, 'Only one admin is allowed');
});

test('admin can create a director account', async () => {
  User.create = async (payload) => payload;

  const response = res();
  await createUser(
    {
      user: { role: 'admin' },
      body: {
        name: 'New Director',
        email: 'director@example.com',
        phone: '9876543210',
        password: 'secret-password',
        role: 'director',
      },
    },
    response,
  );

  assert.equal(response.statusCode, 201);
  assert.equal(response.body.data.role, 'director');
});

test('admin can read an admin profile', async () => {
  User.findById = async () => ({ _id: 'admin-2', role: 'admin' });

  const response = res();
  await getUser({ user: { role: 'admin' }, params: { id: 'admin-2' } }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.data.role, 'admin');
});

test('admin cannot promote a second admin', async () => {
  User.findById = async () => ({ _id: 'sales-1', role: 'sales' });
  User.exists = async () => ({ _id: 'admin-1' });

  const response = res();
  await updateUser(
    {
      user: { role: 'admin' },
      params: { id: 'sales-1' },
      body: { role: 'admin' },
    },
    response,
  );

  assert.equal(response.statusCode, 400);
  assert.equal(response.body.error.message, 'Only one admin is allowed');
});

test('updates user display name without changing assignment identity', async () => {
  User.findById = async () => ({ _id: 'sales-1', role: 'sales' });
  User.findByIdAndUpdate = async (id, update) => {
    assert.equal(id, 'sales-1');
    assert.deepEqual(update, { name: 'Updated Name' });
    return { _id: id, role: 'sales', name: update.name };
  };

  const response = res();
  await updateUser(
    {
      user: { role: 'admin' },
      params: { id: 'sales-1' },
      body: { name: 'Updated Name' },
    },
    response,
  );

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.data._id, 'sales-1');
  assert.equal(response.body.data.name, 'Updated Name');
});

test('user updates ignore fields outside the editable profile allowlist', async () => {
  User.findById = async () => ({ _id: 'sales-1', role: 'sales' });
  User.findByIdAndUpdate = async (_id, update) => {
    assert.deepEqual(update, { name: 'Sales User' });
    return { _id, role: 'sales', name: update.name };
  };

  const response = res();
  await updateUser(
    {
      user: { role: 'admin' },
      params: { id: 'sales-1' },
      body: { name: 'Sales User', passwordHash: 'bad', permissions: ['admin'], tokenVersion: 999 },
    },
    response,
  );

  assert.equal(response.statusCode, 200);
});

test('assigns an employee to an active team lead with room on their team', async () => {
  let managerQuery;
  User.exists = async () => null;
  User.findOne = async (filter) => {
    managerQuery = filter;
    return { _id: filter._id, role: 'team-lead', status: 'active' };
  };
  User.countDocuments = async () => 19;
  User.create = async (payload) => payload;

  const response = res();
  await createUser(
    {
      body: {
        name: 'Team Member',
        email: 'member@example.com',
        phone: '9876543210',
        password: 'secret-password',
        role: 'sales',
        manager: 'team-lead-1',
      },
    },
    response,
  );

  assert.equal(response.statusCode, 201);
  assert.equal(response.body.data.manager, 'team-lead-1');
  assert.equal(managerQuery.role, 'team-lead');
});

test('requires team leads to report to an active manager', async () => {
  let managerQuery;
  User.exists = async () => null;
  User.findOne = async (filter) => {
    managerQuery = filter;
    return { _id: filter._id, role: 'manager', status: 'active' };
  };
  User.countDocuments = async () => 1;
  User.create = async (payload) => payload;

  const response = res();
  await createUser(
    {
      body: {
        name: 'Team Lead',
        email: 'lead@example.com',
        phone: '9876543210',
        password: 'secret-password',
        role: 'team-lead',
        manager: 'manager-1',
      },
    },
    response,
  );

  assert.equal(response.statusCode, 201);
  assert.equal(response.body.data.manager, 'manager-1');
  assert.equal(managerQuery.role, 'manager');
});

test('prevents a team lead from receiving more than 20 team members', async () => {
  User.exists = async () => null;
  User.findOne = async (filter) => ({ _id: filter._id, role: 'team-lead', status: 'active' });
  User.countDocuments = async () => 20;

  const response = res();
  await createUser(
    {
      body: {
        name: 'Extra Member',
        email: 'extra@example.com',
        phone: '9876543210',
        password: 'secret-password',
        role: 'sales',
        manager: 'team-lead-1',
      },
    },
    response,
  );

  assert.equal(response.statusCode, 400);
  assert.equal(response.body.error.message, 'A team lead can have at most 20 direct reports');
});

test('admin and superadmin can change reporting people, while inactive users and cycles are rejected', async () => {
  const userId = new mongoose.Types.ObjectId().toString();
  const activeId = new mongoose.Types.ObjectId().toString();
  const inactiveId = new mongoose.Types.ObjectId().toString();
  const descendantId = new mongoose.Types.ObjectId().toString();
  User.findById = async () => ({ _id: userId, role: 'sales', reportingTo: [] });
  User.find = (filter) => ({
    select() { return this; },
    limit: async () => {
      if (filter._id) return filter._id.$in.filter((id) => id !== inactiveId).map((_id) => ({ _id }));
      return String(filter.$or[0].reportingTo) === userId ? [{ _id: descendantId }] : [];
    },
  });
  User.findByIdAndUpdate = async (_id, update) => ({ _id, ...update });
  for (const role of ['admin', 'superadmin']) {
    const request = { user: { _id: new mongoose.Types.ObjectId(), role }, params: { id: userId } };
    const allowed = res();
    await updateUser({ ...request, body: { reportingTo: [activeId] } }, allowed);
    assert.equal(allowed.statusCode, 200);
    assert.deepEqual(allowed.body.data.reportingTo, [activeId]);
    for (const id of [inactiveId, descendantId]) {
      const rejected = res();
      await updateUser({ ...request, body: { reportingTo: [id] } }, rejected);
      assert.equal(rejected.statusCode, 400);
    }
  }
});


test('changing a primary manager is validated even when reporting relationships are supplied', async () => {
  const userId = new mongoose.Types.ObjectId().toString();
  const managerId = new mongoose.Types.ObjectId().toString();
  User.findById = async () => ({ _id: userId, role: 'sales', reportingTo: [] });
  User.find = (filter) => ({
    select() { return this; },
    limit: async () => filter._id ? [{ _id: managerId }] : [],
  });
  User.findOne = async () => null;
  const response = res();
  await updateUser({ user: { _id: new mongoose.Types.ObjectId(), role: 'admin' }, params: { id: userId }, body: { manager: managerId, reportingTo: [managerId] } }, response);
  assert.equal(response.statusCode, 400);
  assert.match(response.body.error.message, /active team lead/i);
});

test('an administrator can replace a reporting manager in one update', async () => {
  const userId = new mongoose.Types.ObjectId().toString();
  const oldId = new mongoose.Types.ObjectId().toString();
  const newId = new mongoose.Types.ObjectId().toString();
  let saved;
  User.findById = async () => ({ _id: userId, role: 'team-lead', manager: oldId, reportingTo: [oldId], additionalDirectors: [] });
  User.findOne = async () => ({ _id: newId, role: 'manager', status: 'active' });
  User.countDocuments = async () => 0;
  User.find = (filter) => ({ select() { return this; }, limit: async () => filter._id ? filter._id.$in.map((_id) => ({ _id })) : [] });
  User.findByIdAndUpdate = async (_id, update) => { saved = update; return { _id, ...update }; };
  const response = res();
  await updateUser({ user: { _id: new mongoose.Types.ObjectId(), role: 'admin' }, params: { id: userId }, body: { manager: newId, reportingTo: [newId] } }, response);
  assert.equal(response.statusCode, 200);
  assert.equal(saved.manager, newId);
  assert.deepEqual(saved.reportingTo, [newId]);
});

test('reporting changes notify the affected user with added and removed people', async () => {
  const { Notification } = await import('../src/models/notification.model.js');
  const previousState = mongoose.connection.readyState;
  const originalNotificationUpdate = Notification.updateOne;
  const userId = new mongoose.Types.ObjectId().toString();
  const previousId = new mongoose.Types.ObjectId().toString();
  const nextId = new mongoose.Types.ObjectId().toString();
  let notification;
  let storedReports = [previousId];
  User.findById = async () => ({ _id: userId, role: 'sales', reportingTo: storedReports });
  User.find = (filter) => ({
    select(field) {
      if (field === 'name') return Promise.resolve([{ _id: previousId, name: 'Previous Manager' }, { _id: nextId, name: 'New Manager' }]);
      return this;
    },
    limit: async () => filter._id ? filter._id.$in.map((_id) => ({ _id })) : [],
  });
  User.findByIdAndUpdate = async (_id, update) => { storedReports = update.reportingTo; return { _id, ...update }; };
  Notification.updateOne = async (filter, update) => { notification = { filter, ...update.$setOnInsert }; };
  mongoose.connection.readyState = 1;
  try {
    const response = res();
    const request = { user: { _id: new mongoose.Types.ObjectId(), role: 'admin' }, params: { id: userId } };
    await updateUser({ ...request, body: { reportingTo: [] } }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(notification.user, userId);
    assert.match(notification.body, /no longer report to Previous Manager/);
    const assigned = res();
    await updateUser({ ...request, body: { reportingTo: [nextId] } }, assigned);
    assert.equal(assigned.statusCode, 200);
    assert.match(notification.body, /now report to New Manager/);
    assert.equal(notification.metadata.type, 'user.reporting-changed');
  } finally {
    mongoose.connection.readyState = previousState;
    Notification.updateOne = originalNotificationUpdate;
  }
});

test('concurrent assignment does not overwrite a reporting person added after the user was read', async () => {
  const userId = new mongoose.Types.ObjectId().toString();
  const managerId = new mongoose.Types.ObjectId().toString();
  User.findById = async () => ({ _id: userId, role: 'sales', reportingTo: [] });
  User.find = (filter) => ({ select() { return this; }, limit: async () => filter._id ? [{ _id: managerId }] : [] });
  User.findOneAndUpdate = async (filter) => {
    assert.equal(filter._id, userId);
    assert.equal(filter.$and.length, 3);
    return null;
  };
  const response = res();
  await updateUser({ user: { _id: new mongoose.Types.ObjectId(), role: 'admin' }, params: { id: userId }, body: { reportingTo: [managerId] } }, response);
  assert.equal(response.statusCode, 409);
  assert.match(response.body.error.message, /refresh/i);
});

test('an administrator can clear a team lead primary reporting person before reassignment', async () => {
  const userId = new mongoose.Types.ObjectId().toString();
  const managerId = new mongoose.Types.ObjectId().toString();
  let saved;
  User.findById = async () => ({ _id: userId, role: 'team-lead', manager: managerId, reportingTo: [managerId], additionalDirectors: [] });
  User.find = () => ({ select() { return this; }, limit: async () => [] });
  User.findByIdAndUpdate = async (_id, update) => { saved = update; return { _id, ...update }; };
  const response = res();
  await updateUser({ user: { _id: new mongoose.Types.ObjectId(), role: 'admin' }, params: { id: userId }, body: { manager: null, reportingTo: [] } }, response);
  assert.equal(response.statusCode, 200);
  assert.equal(saved.manager, null);
  assert.deepEqual(saved.reportingTo, []);
});

test('directors cannot be assigned a reporting person but legacy assignments can be cleared', async () => {
  const directorId = new mongoose.Types.ObjectId().toString();
  const parentId = new mongoose.Types.ObjectId().toString();
  const actor = { _id: new mongoose.Types.ObjectId(), role: 'admin' };
  User.find = (filter) => ({ select() { return this; }, limit: async () => filter._id ? filter._id.$in.map((_id) => ({ _id })) : [] });
  User.findByIdAndUpdate = async (_id, update) => ({ _id, ...update });

  User.findById = async () => ({ _id: directorId, role: 'director', reportingTo: [] });
  const assignment = res();
  await updateUser({ user: actor, params: { id: directorId }, body: { reportingTo: [parentId] } }, assignment);
  assert.equal(assignment.statusCode, 400);
  assert.match(assignment.body.error.message, /directors cannot report/i);

  User.findById = async () => ({ _id: directorId, role: 'director', reportingTo: [parentId] });
  const unchanged = res();
  await updateUser({ user: actor, params: { id: directorId }, body: { name: 'Updated' } }, unchanged);
  assert.equal(unchanged.statusCode, 200);
  const cleared = res();
  await updateUser({ user: actor, params: { id: directorId }, body: { reportingTo: [] } }, cleared);
  assert.equal(cleared.statusCode, 200);
  assert.deepEqual(cleared.body.data.reportingTo, []);
});

test('a director cannot be created with a reporting relationship', async () => {
  const parentId = new mongoose.Types.ObjectId().toString();
  const response = res();
  await createUser({ user: { _id: new mongoose.Types.ObjectId(), role: 'admin' }, body: { name: 'Director', email: 'director@example.com', phone: '9876543210', role: 'director', reportingTo: [parentId] } }, response);
  assert.equal(response.statusCode, 400);
  assert.match(response.body.error.message, /directors cannot report/i);
});
