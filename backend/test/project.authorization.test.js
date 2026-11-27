import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { addCollaboratorTeam, approveMilestone, createDepartment, createProject, createMilestone, declineMilestone, getProject, listCollaboratorTeam, listDelayedMilestones, listDepartments, listProjects, listProjectPeople, submitMilestone, updateProject } from '../src/controllers/project.controller.js';
import { Department } from '../src/models/department.model.js';
import { User } from '../src/models/user.model.js';
import { Project } from '../src/models/project.model.js';
import { Milestone } from '../src/models/milestone.model.js';
import { AuditLog } from '../src/models/audit-log.model.js';
import { Notification } from '../src/models/notification.model.js';
import { createAttachmentToken } from '../src/services/upload.service.js';
import { restrictAdminProjectChanges } from '../src/routes/project.routes.js';
import { restrictAdminTaskChanges } from '../src/routes/task.routes.js';
import mongoose from 'mongoose';

const originalFind = User.findOne;
const originalExists = User.exists;
const originalCreate = Department.create;
const originals = { find: User.find, updateMany: User.updateMany, departmentFind: Department.findOne, projectFind: Project.findOne, projectList: Project.find, projectCount: Project.countDocuments, projectCreate: Project.create, milestoneCreate: Milestone.create, milestoneFindById: Milestone.findById, milestoneUpdate: Milestone.findOneAndUpdate, auditCreate: AuditLog.create, notificationUpdateOne: Notification.updateOne, notificationInsertMany: Notification.insertMany, connectionReadyState: mongoose.connection.readyState };
afterEach(() => { User.findOne = originalFind; User.exists = originalExists; Department.create = originalCreate; User.find = originals.find; User.updateMany = originals.updateMany; Department.findOne = originals.departmentFind; Project.findOne = originals.projectFind; Project.find = originals.projectList; Project.countDocuments = originals.projectCount; Project.create = originals.projectCreate; Milestone.create = originals.milestoneCreate; Milestone.findById = originals.milestoneFindById; Milestone.findOneAndUpdate = originals.milestoneUpdate; AuditLog.create = originals.auditCreate; Notification.updateOne = originals.notificationUpdateOne; Notification.insertMany = originals.notificationInsertMany; mongoose.connection.readyState = originals.connectionReadyState; });

function response() {
  return { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}

test('department listing paginates active departments and rejects invalid pages', async () => {
  const originalFind = Department.find;
  const originalCount = Department.countDocuments;
  let offset;
  Department.find = (filter) => {
    assert.deepEqual(filter, { status: 'active' });
    return { populate() { return this; }, sort() { return this; }, skip(value) { offset = value; return this; }, limit() { return Promise.resolve([]); } };
  };
  Department.countDocuments = async () => 41;
  try {
    const result = response();
    await listDepartments({ query: { page: '2' } }, result);
    assert.equal(offset, 20);
    assert.deepEqual(result.body.meta, { page: 2, limit: 20, total: 41 });
    const invalid = response();
    await listDepartments({ query: { page: '0' } }, invalid);
    assert.equal(invalid.statusCode, 400);
  } finally { Department.find = originalFind; Department.countDocuments = originalCount; }
});

test('project collaborators can add only active reporting-team members without changing existing access', async () => {
  const owner = new mongoose.Types.ObjectId();
  const actor = new mongoose.Types.ObjectId();
  const member = new mongoose.Types.ObjectId();
  const viewer = new mongoose.Types.ObjectId();
  const outsider = new mongoose.Types.ObjectId();
  const project = { _id: new mongoose.Types.ObjectId(), name: 'Project', owner, members: [actor], viewers: [], notificationOutbox: [], save: async () => {}, populate: async () => {}, toObject() { return { ...this }; } };
  Project.findOne = async (filter) => String(filter.members) === String(actor) ? project : null;
  User.find = (filter) => ({ select() { return this; }, sort() { return this; }, limit() {
    if (filter.$or) return Promise.resolve(String(filter.$or[0].reportingTo) === String(actor) ? [{ _id: member }, { _id: viewer }] : []);
    const available = [member, viewer].filter((id) => filter._id.$in.map(String).includes(String(id)));
    return Promise.resolve(available.map((_id) => ({ _id })));
  } });
  AuditLog.create = async () => ({});
  const req = { user: { _id: actor, role: 'manager', name: 'Manager' }, params: { id: String(project._id) } };
  const list = response();
  await listCollaboratorTeam(req, list);
  assert.deepEqual(list.body.data.map((person) => String(person._id)), [String(member), String(viewer)]);
  const denied = response();
  await addCollaboratorTeam({ ...req, body: { members: [String(outsider)] } }, denied);
  assert.equal(denied.statusCode, 403);
  const duplicate = response();
  await addCollaboratorTeam({ ...req, body: { viewers: [String(owner)] } }, duplicate);
  assert.equal(duplicate.statusCode, 409);
  const invalid = response();
  await addCollaboratorTeam({ ...req, body: { members: [String(member)], name: 'Changed' } }, invalid);
  assert.equal(invalid.statusCode, 400);
  const result = response();
  await addCollaboratorTeam({ ...req, body: { members: [String(member)], viewers: [String(viewer)] } }, result);
  assert.equal(result.statusCode, 200);
  assert.deepEqual(project.members.map(String), [String(actor), String(member)]);
  assert.deepEqual(project.viewers.map(String), [String(viewer)]);
  assert.ok(project.notificationOutbox[0].recipients.includes(String(owner)));
  assert.equal(project.notificationOutbox[0].metadata.type, 'project.people-added');
  const notMember = response();
  await addCollaboratorTeam({ ...req, user: { _id: outsider, role: 'sales' }, body: { members: [String(member)] } }, notMember);
  assert.equal(notMember.statusCode, 404);
});

test('concurrent project sharing changes return a conflict', async () => {
  const actor = new mongoose.Types.ObjectId();
  const child = new mongoose.Types.ObjectId();
  Project.findOne = async () => ({ _id: new mongoose.Types.ObjectId(), owner: new mongoose.Types.ObjectId(), members: [actor], viewers: [], save: async () => { const error = new Error('conflict'); error.name = 'VersionError'; throw error; } });
  User.find = (filter) => ({ select() { return this; }, limit() { return Promise.resolve(filter.$or ? (String(filter.$or[0].reportingTo) === String(actor) ? [{ _id: child }] : []) : [{ _id: child }]); } });
  const result = response();
  await addCollaboratorTeam({ user: { _id: actor, role: 'manager' }, params: { id: String(new mongoose.Types.ObjectId()) }, body: { members: [String(child)] } }, result);
  assert.equal(result.statusCode, 409);
});

test('project owner can retain collaborator-added people outside their own hierarchy when adding another person', async () => {
  const owner = new mongoose.Types.ObjectId();
  const existingMember = new mongoose.Types.ObjectId();
  const newMember = new mongoose.Types.ObjectId();
  const project = { _id: new mongoose.Types.ObjectId(), owner, name: 'Project', members: [existingMember], viewers: [], notificationOutbox: [], save: async () => {}, populate: async () => {}, toObject() { return { ...this }; } };
  Project.findOne = async () => project;
  User.find = (filter) => ({ select() { return this; }, limit() {
    if (filter.$or) return Promise.resolve(String(filter.$or[0].reportingTo) === String(owner) ? [{ _id: newMember }] : []);
    return Promise.resolve(filter._id.$in.map((_id) => ({ _id })));
  } });
  AuditLog.create = async () => ({});
  const result = response();
  await updateProject({ user: { _id: owner, role: 'manager' }, params: { id: String(project._id) }, body: { members: [String(existingMember), String(newMember)] } }, result);
  assert.equal(result.statusCode, 200);
  assert.deepEqual(project.members.map(String), [String(existingMember), String(newMember)]);
});

test('delayed milestone listing limits results to accessible active projects and paginates', async () => {
  const actor = new mongoose.Types.ObjectId();
  const originalAggregate = Milestone.aggregate;
  let pipeline;
  Milestone.aggregate = async (value) => { pipeline = value; return [{ items: [], total: [{ count: 8 }] }]; };
  try {
    for (const role of ['director', 'manager']) {
      const result = response();
      await listDelayedMilestones({ user: { _id: actor, role }, query: { page: '2' } }, result);
      assert.deepEqual(pipeline[0].$match.status.$in, ['planned', 'active', 'review']);
      assert.equal(pipeline[0].$match.dueDate.$lt.getUTCHours(), 0);
      assert.deepEqual(pipeline[3].$match.$or, [{ 'project.owner': actor }, { 'project.members': actor }, { 'project.viewers': actor }]);
      assert.equal(pipeline[3].$match['project.status'], 'active');
      assert.equal(pipeline[5].$facet.items[0].$skip, 6);
      assert.deepEqual(result.body.meta, { page: 2, limit: 6, total: 8 });
    }
    const invalid = response();
    await listDelayedMilestones({ user: { _id: actor, role: 'director' }, query: { page: '0' } }, invalid);
    assert.equal(invalid.statusCode, 400);
  } finally { Milestone.aggregate = originalAggregate; }
});

test('admin task access is read-only while other roles can make requests', () => {
  for (const method of ['POST', 'PATCH', 'DELETE']) {
    const denied = response();
    let nextCalled = false;
    restrictAdminTaskChanges({ user: { role: 'admin' }, method }, denied, () => { nextCalled = true; });
    assert.equal(denied.statusCode, 403);
    assert.equal(nextCalled, false);
  }
  for (const [role, method] of [['admin', 'GET'], ['manager', 'POST']]) {
    let nextCalled = false;
    restrictAdminTaskChanges({ user: { role }, method }, response(), () => { nextCalled = true; });
    assert.equal(nextCalled, true);
  }
});

test('admin project access is read-only while retaining department administration', () => {
  for (const method of ['POST', 'PATCH', 'DELETE']) {
    const denied = response();
    let nextCalled = false;
    restrictAdminProjectChanges({ user: { role: 'admin' }, method }, denied, () => { nextCalled = true; });
    assert.equal(denied.statusCode, 403);
    assert.equal(nextCalled, false);
  }
  for (const [role, method] of [['admin', 'GET'], ['manager', 'POST']]) {
    let nextCalled = false;
    restrictAdminProjectChanges({ user: { role }, method }, response(), () => { nextCalled = true; });
    assert.equal(nextCalled, true);
  }
});

test('project detail and filtered listing retain record-level scope', async () => {
  const actor = new mongoose.Types.ObjectId();
  const projectId = new mongoose.Types.ObjectId();
  let detailFilter;
  Project.findOne = (filter) => { detailFilter = filter; return { select() { return this; }, populate() { return this; }, then(resolve) { resolve(null); } }; };
  const detail = response();
  await getProject({ user: { _id: actor, role: 'manager' }, params: { id: String(projectId) } }, detail);
  assert.equal(detail.statusCode, 404);
  assert.deepEqual(detailFilter.$or, [{ owner: actor }, { members: actor }, { viewers: actor }]);
  let listFilter;
  Project.find = (filter) => { listFilter = filter; return { select() { return this; }, populate() { return this; }, sort() { return this; }, skip() { return this; }, limit() { return Promise.resolve([]); } }; };
  Project.countDocuments = async (filter) => { assert.deepEqual(filter, listFilter); return 0; };
  const list = response();
  await listProjects({ user: { _id: actor, role: 'manager' }, query: { page: '1', search: 'A.*', owner: 'me' } }, list);
  assert.deepEqual(listFilter.$or, [{ owner: actor }, { members: actor }, { viewers: actor }]);
  assert.equal(listFilter.owner, actor);
  assert.equal(listFilter.$and[0].$or[0].name.$regex, 'A\\.\\*');
  assert.equal(list.body.meta.total, 0);
});

test('project department filter includes primary and additional departments', async () => {
  const department = String(new mongoose.Types.ObjectId());
  let query;
  Project.find = (filter) => { query = filter; return { select() { return this; }, populate() { return this; }, sort() { return this; }, skip() { return this; }, limit() { return Promise.resolve([]); } }; };
  Project.countDocuments = async () => 0;
  await listProjects({ user: { _id: new mongoose.Types.ObjectId(), role: 'manager' }, query: { page: '1', department } }, response());
  assert.deepEqual(query.$and, [{ $or: [{ department }, { departments: department }] }]);
});

test('meeting project options include only the caller\'s owned or collaborated projects', async () => {
  const actor = new mongoose.Types.ObjectId();
  let filter;
  Project.find = (value) => { filter = value; return { select() { return this; }, populate() { return this; }, sort() { return this; }, skip() { return this; }, limit() { return Promise.resolve([]); } }; };
  Project.countDocuments = async () => 0;
  await listProjects({ user: { _id: actor, role: 'manager' }, query: { page: '1', meetingEligible: 'true', search: 'design' } }, response());
  assert.deepEqual(filter.$or, [{ owner: actor }, { members: actor }]);
  assert.equal(filter.$and[0].$or[0].name.$regex, 'design');
  const admin = response();
  await listProjects({ user: { _id: actor, role: 'admin' }, query: { page: '1', meetingEligible: 'true' } }, admin);
  assert.deepEqual(admin.body.data, []);
});

test('only the project owner can update permitted project fields', async () => {
  const owner = new mongoose.Types.ObjectId();
  const outsider = new mongoose.Types.ObjectId();
  const projectId = new mongoose.Types.ObjectId();
  let saved = false;
  const project = { _id: projectId, owner, name: 'Old name', description: '', members: [], viewers: [], save: async () => { saved = true; }, populate: async () => {}, toObject() { return { ...this }; } };
  Project.findOne = async (filter) => String(filter.owner) === String(owner) ? project : null;
  for (const role of ['manager', 'director', 'admin']) {
    const denied = response();
    await updateProject({ user: { _id: outsider, role }, params: { id: String(projectId) }, body: { name: 'Changed' } }, denied);
    assert.equal(denied.statusCode, role === 'admin' ? 403 : 404);
    assert.equal(saved, false);
  }
  const invalid = response();
  await updateProject({ user: { _id: owner, role: 'director' }, params: { id: String(projectId) }, body: { owner: String(outsider) } }, invalid);
  assert.equal(invalid.statusCode, 400);
  assert.equal(saved, false);
  AuditLog.create = async () => ({});
  const success = response();
  await updateProject({ user: { _id: owner, role: 'director' }, params: { id: String(projectId) }, body: { name: ' Dubai ', description: ' Example ' } }, success);
  assert.equal(success.statusCode, 200);
  assert.equal(project.name, 'Dubai');
  assert.equal(project.description, 'Example');
  assert.equal(saved, true);
});

test('project owner can update sharing only with eligible active people', async () => {
  const owner = new mongoose.Types.ObjectId();
  const collaborator = new mongoose.Types.ObjectId();
  const outsider = new mongoose.Types.ObjectId();
  const project = { _id: new mongoose.Types.ObjectId(), owner, members: [], viewers: [], save: async () => {}, populate: async () => {}, toObject() { return { ...this }; } };
  Project.findOne = async () => project;
  User.find = (filter) => ({ select() { return this; }, limit() {
    if (filter.$or) return Promise.resolve(String(filter.$or[0].reportingTo) === String(owner) ? [{ _id: collaborator }] : []);
    return Promise.resolve(filter._id.$in.map((_id) => ({ _id })));
  } });
  AuditLog.create = async () => ({});
  const request = { user: { _id: owner, role: 'manager' }, params: { id: String(project._id) } };
  const denied = response();
  await updateProject({ ...request, body: { viewers: [String(outsider)] } }, denied);
  assert.equal(denied.statusCode, 403);
  const allowed = response();
  await updateProject({ ...request, body: { members: [String(collaborator)], viewers: [] } }, allowed);
  assert.equal(allowed.statusCode, 200);
  assert.deepEqual(project.members.map(String), [String(collaborator)]);
});

test('admin can create a department while ordinary users cannot', async () => {
  const managerId = new mongoose.Types.ObjectId();
  User.find = () => ({ select() { return this; }, limit() { return Promise.resolve([{ _id: managerId, role: 'manager', department: null }]); } });
  User.updateMany = async () => ({});
  Department.create = async (value) => ({ ...value, populate: async () => {} });
  AuditLog.create = async () => ({});
  const request = { body: { name: 'Sales', code: 'SALES', manager: String(managerId) } };
  const admin = response();
  const member = response();
  await createDepartment({ ...request, user: { role: 'admin' } }, admin);
  await createDepartment({ ...request, user: { role: 'sales' } }, member);
  assert.equal(admin.statusCode, 201);
  assert.equal(member.statusCode, 403);
});

test('department creation validates manager IDs and reports duplicate codes', async () => {
  const invalid = response();
  await createDepartment({ user: { role: 'admin' }, body: { name: 'Sales', code: 'SALES', manager: 'invalid' } }, invalid);
  assert.equal(invalid.statusCode, 400);
  const managerId = new mongoose.Types.ObjectId();
  User.find = () => ({ select() { return this; }, limit() { return Promise.resolve([{ _id: managerId, role: 'manager', department: null }]); } });
  Department.create = async () => { const error = new Error('duplicate'); error.code = 11000; throw error; };
  const duplicate = response();
  await createDepartment({ user: { role: 'admin' }, body: { name: 'Sales', code: 'SALES', manager: String(managerId) } }, duplicate);
  assert.equal(duplicate.statusCode, 409);
});

test('only admins can create a department without assigning a manager', async () => {
  let saved;
  Department.create = async (value) => { saved = value; return { _id: new mongoose.Types.ObjectId(), ...value, populate: async () => {} }; };
  AuditLog.create = async () => ({});
  const request = { body: { name: 'Digital', code: 'DIGITAL' } };
  for (const role of ['director', 'manager']) {
    const denied = response();
    await createDepartment({ ...request, user: { role } }, denied);
    assert.equal(denied.statusCode, 403);
  }
  const allowed = response();
  await createDepartment({ ...request, user: { role: 'admin', _id: new mongoose.Types.ObjectId() } }, allowed);
  assert.equal(allowed.statusCode, 201);
  assert.equal(saved.manager, undefined);
});

test('admin can create a department with team leads and team members', async () => {
  const manager = new mongoose.Types.ObjectId();
  const teamLead = new mongoose.Types.ObjectId();
  const teamMember = new mongoose.Types.ObjectId();
  let assigned;
  User.find = () => ({ select() { return this; }, limit() { return Promise.resolve([
    { _id: manager, role: 'manager', department: null },
    { _id: teamLead, role: 'team-lead', department: null },
    { _id: teamMember, role: 'sales', department: null },
  ]); } });
  Department.create = async (value) => ({ _id: new mongoose.Types.ObjectId(), ...value, populate: async () => {} });
  User.updateMany = async (filter, update) => { assigned = { filter, update }; };
  AuditLog.create = async () => ({});
  const result = response();
  await createDepartment({
    user: { role: 'admin', _id: new mongoose.Types.ObjectId() },
    body: { name: 'Sales', code: 'SALES', manager: String(manager), teamLeads: [String(teamLead)], teamMembers: [String(teamMember)] },
  }, result);
  assert.equal(result.statusCode, 201);
  assert.deepEqual(assigned.filter._id.$in.map(String).sort(), [manager, teamLead, teamMember].map(String).sort());
  assert.equal(assigned.update.department, result.body.data._id);
});

test('department creation rejects team members already assigned elsewhere', async () => {
  const teamMember = new mongoose.Types.ObjectId();
  User.find = () => ({ select() { return this; }, limit() { return Promise.resolve([{ _id: teamMember, role: 'sales', department: new mongoose.Types.ObjectId() }]); } });
  const result = response();
  await createDepartment({ user: { role: 'admin' }, body: { name: 'Sales', code: 'SALES', teamMembers: [String(teamMember)] } }, result);
  assert.equal(result.statusCode, 400);
  assert.equal(result.body.error.message, 'One or more people already belong to a department');
});

test('admin cannot create a project', async () => {
  let created = false;
  Project.create = async () => { created = true; };
  const result = response();
  await createProject({ user: { role: 'admin' }, body: {} }, result);
  assert.equal(result.statusCode, 403);
  assert.equal(created, false);
});

test('non-admin project creation assigns the authenticated creator as owner and limits team members to reporting scope', async () => {
  const actor = new mongoose.Types.ObjectId();
  const report = new mongoose.Types.ObjectId();
  const outsider = new mongoose.Types.ObjectId();
  const department = new mongoose.Types.ObjectId();
  let saved;
  User.find = (filter) => ({ select() { return this; }, limit() {
    if (filter.$or) return Promise.resolve(String(filter.$or[0].reportingTo) === String(actor) ? [{ _id: report }] : []);
    return Promise.resolve(filter._id.$in.map((_id) => ({ _id })));
  } });
  Department.findOne = async () => ({ _id: department });
  Project.create = async (value) => { saved = value; return { _id: new mongoose.Types.ObjectId(), ...value, populate: async () => {} }; };
  AuditLog.create = async () => ({});
  const body = { name: 'Catalogue', department: String(department), members: [] };
  const denied = response();
  await createProject({ user: { _id: actor, role: 'manager' }, body: { ...body, members: [String(outsider)] } }, denied);
  assert.equal(denied.statusCode, 403);
  assert.equal(saved, undefined);
  const allowed = response();
  await createProject({ user: { _id: actor, role: 'manager' }, body }, allowed);
  assert.equal(allowed.statusCode, 201);
  assert.equal(String(saved.owner), String(actor));
  assert.match(saved.code, /^P-\d{6}$/);
  assert.deepEqual(saved.members, []);
});

test('project creation stores viewers separately and rejects overlapping or out-of-scope access', async () => {
  const actor = new mongoose.Types.ObjectId();
  const collaborator = new mongoose.Types.ObjectId();
  const viewer = new mongoose.Types.ObjectId();
  const outsider = new mongoose.Types.ObjectId();
  const department = new mongoose.Types.ObjectId();
  let saved;
  User.find = (filter) => ({ select() { return this; }, limit() {
    if (filter.$or) return Promise.resolve(String(filter.$or[0].reportingTo) === String(actor) ? [{ _id: collaborator }, { _id: viewer }] : []);
    return Promise.resolve(filter._id.$in.map((_id) => ({ _id })));
  } });
  Department.findOne = async () => ({ _id: department });
  Project.create = async (value) => { saved = value; return { _id: new mongoose.Types.ObjectId(), ...value, populate: async () => {} }; };
  AuditLog.create = async () => ({});
  const request = { user: { _id: actor, role: 'manager' }, body: { name: 'Example', department: String(department), members: [String(collaborator)], viewers: [String(viewer)] } };
  const success = response();
  await createProject(request, success);
  assert.equal(success.statusCode, 201);
  assert.deepEqual(saved.members.map(String), [String(collaborator)]);
  assert.deepEqual(saved.viewers.map(String), [String(viewer)]);
  const overlap = response();
  await createProject({ ...request, body: { ...request.body, viewers: [String(collaborator)] } }, overlap);
  assert.equal(overlap.statusCode, 400);
  const denied = response();
  await createProject({ ...request, body: { ...request.body, viewers: [String(outsider)] } }, denied);
  assert.equal(denied.statusCode, 403);
});

test('projects can include multiple active departments with the first as primary', async () => {
  const actor = new mongoose.Types.ObjectId();
  const first = new mongoose.Types.ObjectId();
  const second = new mongoose.Types.ObjectId();
  let saved;
  User.find = () => ({ select() { return this; }, limit: async () => [] });
  Department.findOne = async ({ _id }) => [_id.toString()].includes(String(first)) || [_id.toString()].includes(String(second)) ? { _id } : null;
  Project.create = async (value) => { saved = value; return { _id: new mongoose.Types.ObjectId(), ...value, populate: async () => {} }; };
  AuditLog.create = async () => ({});
  const request = { user: { _id: actor, role: 'manager' }, body: { name: 'Joint project', departments: [String(first), String(second)] } };
  const result = response();
  await createProject(request, result);
  assert.equal(result.statusCode, 201);
  assert.equal(String(saved.department), String(first));
  assert.deepEqual(saved.departments.map(String), [String(first), String(second)]);
  const invalid = response();
  await createProject({ ...request, body: { ...request.body, departments: [String(first), String(new mongoose.Types.ObjectId())] } }, invalid);
  assert.equal(invalid.statusCode, 400);
});

test('project owners can add departments but cannot remove the primary department', async () => {
  const owner = new mongoose.Types.ObjectId();
  const first = new mongoose.Types.ObjectId();
  const second = new mongoose.Types.ObjectId();
  const project = { _id: new mongoose.Types.ObjectId(), owner, department: first, members: [], viewers: [], save: async () => {}, populate: async () => {}, toObject() { return { ...this }; } };
  Project.findOne = async () => project;
  Department.findOne = async ({ _id }) => ({ _id });
  AuditLog.create = async () => ({});
  const request = { user: { _id: owner, role: 'manager' }, params: { id: String(project._id) } };
  const denied = response();
  await updateProject({ ...request, body: { departments: [String(second)] } }, denied);
  assert.equal(denied.statusCode, 400);
  const allowed = response();
  await updateProject({ ...request, body: { departments: [String(first), String(second)] } }, allowed);
  assert.equal(allowed.statusCode, 200);
  assert.deepEqual(project.departments.map(String), [String(first), String(second)]);
});

test('project creation stores notification intent for every collaborator and viewer with the project', async () => {
  const actor = new mongoose.Types.ObjectId();
  const collaborator = new mongoose.Types.ObjectId();
  const viewer = new mongoose.Types.ObjectId();
  const department = new mongoose.Types.ObjectId();
  let saved;
  User.find = (filter) => ({ select(fields) {
    if (fields === 'email') return Promise.resolve([]);
    return this;
  }, limit() {
    if (filter.$or) return Promise.resolve(String(filter.$or[0].reportingTo) === String(actor) ? [{ _id: collaborator }, { _id: viewer }] : []);
    return Promise.resolve(filter._id.$in.map((_id) => ({ _id })));
  } });
  Department.findOne = async () => ({ _id: department });
  Project.create = async (value) => { saved = value; return { ...value, populate: async () => {} }; };
  AuditLog.create = async () => ({});
  mongoose.connection.readyState = 1;

  const result = response();
  await createProject({
    user: { _id: actor, role: 'manager', name: 'Project owner' },
    body: { name: 'Catalogue refresh', department: String(department), members: [String(collaborator)], viewers: [String(viewer)] },
  }, result);

  assert.equal(result.statusCode, 201);
  assert.deepEqual(new Set(saved.notificationOutbox[0].recipients.map(String)), new Set([String(collaborator), String(viewer)]));
  assert.equal(saved.notificationOutbox[0].metadata.type, 'project.created');
  assert.equal(String(saved.notificationOutbox[0].metadata.projectId), String(result.body.data._id));
});

test('project updates store notification intent with the project changes', async () => {
  const owner = new mongoose.Types.ObjectId();
  const collaborator = new mongoose.Types.ObjectId();
  const viewer = new mongoose.Types.ObjectId();
  const project = { _id: new mongoose.Types.ObjectId(), owner, name: 'Old', members: [collaborator], viewers: [viewer], save: async () => {}, populate: async () => {}, toObject() { return { ...this }; } };
  Project.findOne = async () => project;
  AuditLog.create = async () => ({});
  User.find = () => ({ select: async () => [] });
  mongoose.connection.readyState = 1;
  const result = response();
  await updateProject({ user: { _id: owner, role: 'manager' }, params: { id: String(project._id) }, body: { name: 'New' } }, result);
  assert.equal(result.statusCode, 200);
  assert.deepEqual(new Set(project.notificationOutbox[0].recipients.map(String)), new Set([String(collaborator), String(viewer)]));
  assert.equal(project.notificationOutbox[0].metadata.type, 'project.updated');
  assert.equal(result.body.data.notificationOutbox, undefined);
});

test('project creation retries with the same key return the existing project after a later failure', async () => {
  const actor = new mongoose.Types.ObjectId();
  const department = new mongoose.Types.ObjectId();
  let saved;
  let creates = 0;
  User.find = () => ({ select() { return this; }, limit: async () => [] });
  Department.findOne = async () => ({ _id: department });
  Project.findOne = () => ({ select: async () => saved });
  Project.create = async (value) => { creates += 1; saved = { ...value, populate: async () => {} }; return saved; };
  AuditLog.create = async () => { throw new Error('Audit temporarily unavailable'); };
  const request = { user: { _id: actor, role: 'manager' }, get: () => '1234567890abcdef', body: { name: 'Catalogue', department: String(department) } };

  await assert.rejects(createProject(request, response()), /Audit temporarily unavailable/);
  assert.equal(saved.notificationOutbox.length, 1);
  const retry = response();
  await createProject(request, retry);
  assert.equal(retry.statusCode, 200);
  assert.equal(creates, 1);
  const mismatch = response();
  await createProject({ ...request, body: { ...request.body, name: 'Different' } }, mismatch);
  assert.equal(mismatch.statusCode, 409);
});

test('project creation accepts verified uploads and rejects forged attachments', async () => {
  const actor = new mongoose.Types.ObjectId();
  const department = new mongoose.Types.ObjectId();
  let saved;
  User.find = () => ({ select() { return this; }, limit: async () => [] });
  Department.findOne = async () => ({ _id: department });
  Project.create = async (value) => { saved = value; return { _id: new mongoose.Types.ObjectId(), ...value, populate: async () => {} }; };
  AuditLog.create = async () => ({});
  const file = { key: 'uploads/example/project.pdf', checksum: 'example', originalName: 'project.pdf' };
  const request = { user: { _id: actor, role: 'manager' }, body: { name: 'Project', department: String(department), attachments: [{ ...file, attachmentToken: 'forged' }] } };
  const denied = response();
  await createProject(request, denied);
  assert.equal(denied.statusCode, 400);
  assert.equal(saved, undefined);
  const accepted = response();
  await createProject({ ...request, body: { ...request.body, attachments: [{ ...file, attachmentToken: createAttachmentToken(file) }] } }, accepted);
  assert.equal(accepted.statusCode, 201);
  assert.equal(saved.attachments[0].key, file.key);
  assert.equal(saved.attachments[0].attachmentToken, undefined);
});

test('only the owner can update project attachments and new files must be verified', async () => {
  const owner = new mongoose.Types.ObjectId();
  const outsider = new mongoose.Types.ObjectId();
  const existing = { key: 'uploads/example/existing.pdf', originalName: 'existing.pdf', checksum: 'old' };
  const upload = { key: 'uploads/example/new.pdf', originalName: 'new.pdf', checksum: 'new' };
  const project = { _id: new mongoose.Types.ObjectId(), owner, attachments: [existing], members: [], viewers: [], save: async () => {}, populate: async () => {}, toObject() { return { ...this }; } };
  Project.findOne = async (filter) => String(filter.owner) === String(owner) ? project : null;
  AuditLog.create = async () => ({});
  const request = { user: { _id: owner, role: 'director' }, params: { id: String(project._id) } };
  const denied = response();
  await updateProject({ ...request, user: { _id: outsider, role: 'manager' }, body: { attachments: [] } }, denied);
  assert.equal(denied.statusCode, 404);
  const forged = response();
  await updateProject({ ...request, body: { attachments: [{ ...upload, attachmentToken: 'bad' }] } }, forged);
  assert.equal(forged.statusCode, 400);
  assert.deepEqual(project.attachments, [existing]);
  const accepted = response();
  await updateProject({ ...request, body: { attachments: [{ ...upload, attachmentToken: createAttachmentToken(upload) }] } }, accepted);
  assert.equal(accepted.statusCode, 200);
  assert.equal(project.attachments.length, 1);
  assert.equal(project.attachments[0].key, upload.key);
  assert.equal(project.attachments[0].attachmentToken, undefined);
});

test('directors can select active director peers as collaborators and viewers', async () => {
  const actor = new mongoose.Types.ObjectId();
  const peer = new mongoose.Types.ObjectId();
  const otherPeer = new mongoose.Types.ObjectId();
  const outsider = new mongoose.Types.ObjectId();
  const department = new mongoose.Types.ObjectId();
  let peopleFilter;
  let saved;
  User.find = (filter) => ({ select() { return this; }, sort() { return this; }, limit() {
    if (filter.$or && filter.$or[0].reportingTo) return Promise.resolve([]);
    if (filter.$or) { peopleFilter = filter; return Promise.resolve([{ _id: peer, role: 'director' }, { _id: otherPeer, role: 'director' }]); }
    if (filter.role === 'director') return Promise.resolve(filter._id.$in.filter((id) => [String(peer), String(otherPeer)].includes(id)).map((_id) => ({ _id })));
    return Promise.resolve(filter._id.$in.map((_id) => ({ _id })));
  } });
  Department.findOne = async () => ({ _id: department });
  Project.create = async (value) => { saved = value; return { _id: new mongoose.Types.ObjectId(), ...value, populate: async () => {} }; };
  AuditLog.create = async () => ({});
  const user = { _id: actor, role: 'director' };
  const people = response();
  await listProjectPeople({ user }, people);
  assert.equal(peopleFilter.status, 'active');
  assert.deepEqual(peopleFilter.$or[1], { role: 'director' });
  const request = { user, body: { name: 'Expansion', department: String(department), members: [String(peer)], viewers: [String(otherPeer)] } };
  const allowed = response();
  await createProject(request, allowed);
  assert.equal(allowed.statusCode, 201);
  assert.deepEqual(saved.members.map(String), [String(peer)]);
  assert.deepEqual(saved.viewers.map(String), [String(otherPeer)]);
  const denied = response();
  await createProject({ ...request, body: { ...request.body, viewers: [String(outsider)] } }, denied);
  assert.equal(denied.statusCode, 403);
});

test('project creation retries a project code collision', async () => {
  const actor = new mongoose.Types.ObjectId();
  const department = new mongoose.Types.ObjectId();
  let attempts = 0;
  User.find = () => ({ select() { return this; }, limit() { return Promise.resolve([]); } });
  Department.findOne = async () => ({ _id: department });
  Project.create = async (value) => {
    attempts += 1;
    if (attempts === 1) throw Object.assign(new Error('duplicate'), { code: 11000, keyPattern: { code: 1 } });
    return { _id: new mongoose.Types.ObjectId(), ...value, populate: async () => {} };
  };
  AuditLog.create = async () => ({});
  const result = response();
  await createProject({ user: { _id: actor, role: 'manager' }, body: { name: 'Dubai', department: String(department), owner: String(new mongoose.Types.ObjectId()) } }, result);
  assert.equal(result.statusCode, 201);
  assert.equal(attempts, 2);
  assert.equal(String(result.body.data.owner), String(actor));
  assert.match(result.body.data.code, /^P-\d{6}$/);
});

test('milestone creation is limited to projects accessible to the user', async () => {
  const actor = new mongoose.Types.ObjectId();
  const projectId = new mongoose.Types.ObjectId();
  let query;
  Project.findOne = async (filter) => { query = filter; return null; };
  let created = false;
  Milestone.create = async () => { created = true; };
  const result = response();
  await createMilestone({ user: { _id: actor, role: 'sales' }, body: { name: 'Ready', project: String(projectId) } }, result);
  assert.equal(result.statusCode, 400);
  assert.deepEqual(query.$or, [{ owner: actor }, { members: actor }]);
  assert.equal(created, false);
});

test('milestones cannot be created already completed', async () => {
  let created = false;
  Milestone.create = async () => { created = true; };
  const result = response();
  await createMilestone({ user: { _id: new mongoose.Types.ObjectId(), role: 'manager' }, body: { name: 'Ready', project: String(new mongoose.Types.ObjectId()), status: 'completed' } }, result);
  assert.equal(result.statusCode, 400);
  assert.equal(created, false);
});

test('admin cannot create a milestone even for an accessible project', async () => {
  let created = false;
  Milestone.create = async () => { created = true; };
  const result = response();
  await createMilestone({ user: { _id: new mongoose.Types.ObjectId(), role: 'admin' }, body: { name: 'Ready', project: String(new mongoose.Types.ObjectId()) } }, result);
  assert.equal(result.statusCode, 403);
  assert.equal(created, false);
});

test('a project member can add a milestone to an accessible project', async () => {
  const actor = new mongoose.Types.ObjectId();
  const projectId = new mongoose.Types.ObjectId();
  let saved;
  Project.findOne = async (filter) => {
    assert.deepEqual(filter.$or, [{ owner: actor }, { members: actor }]);
    return { _id: projectId };
  };
  Milestone.create = async (value) => { saved = value; return { _id: new mongoose.Types.ObjectId(), ...value, populate: async () => {} }; };
  AuditLog.create = async () => ({});
  const result = response();
  await createMilestone({ user: { _id: actor, role: 'sales' }, body: { name: 'Catalogue ready', project: String(projectId) } }, result);
  assert.equal(result.statusCode, 201);
  assert.equal(saved.name, 'Catalogue ready');
  assert.equal(String(saved.project), String(projectId));
});

test('milestone creation notifies the project owner, collaborators, and viewers except its creator', async () => {
  const owner = new mongoose.Types.ObjectId();
  const actor = new mongoose.Types.ObjectId();
  const collaborator = new mongoose.Types.ObjectId();
  const viewer = new mongoose.Types.ObjectId();
  const projectId = new mongoose.Types.ObjectId();
  let saved;
  Project.findOne = async () => ({ _id: projectId, name: 'Catalogue refresh', owner, members: [actor, collaborator], viewers: [viewer] });
  Milestone.create = async (value) => { saved = value; return { ...value, populate: async () => {} }; };
  AuditLog.create = async () => ({});

  const result = response();
  await createMilestone({ user: { _id: actor, role: 'manager', name: 'Project member' }, body: { name: 'Final review', project: String(projectId) } }, result);

  assert.equal(result.statusCode, 201);
  assert.equal(saved.notificationOutbox.length, 1);
  const event = saved.notificationOutbox[0];
  assert.deepEqual(new Set(event.recipients.map(String)), new Set([String(owner), String(collaborator), String(viewer)]));
  assert.equal(event.metadata.type, 'milestone.created');
  assert.equal(String(event.metadata.projectId), String(projectId));
  assert.equal(String(event.metadata.milestoneId), String(result.body.data._id));
});

test('milestone review and approval notify project members and reject unauthorized users', async () => {
  const owner = new mongoose.Types.ObjectId();
  const collaborator = new mongoose.Types.ObjectId();
  const viewer = new mongoose.Types.ObjectId();
  const project = { _id: new mongoose.Types.ObjectId(), name: 'Catalogue', owner, members: [collaborator], viewers: [viewer] };
  const milestone = { _id: new mongoose.Types.ObjectId(), project: project._id, name: 'Ready', status: 'active', populate: async () => {} };
  const events = [];
  Milestone.findById = async () => milestone;
  Project.findOne = async (filter) => {
    const actor = filter.members || filter.$or?.[0]?.owner;
    return [String(owner), String(collaborator)].includes(String(actor)) && (!filter.members || String(actor) === String(collaborator)) ? project : null;
  };
  Milestone.findOneAndUpdate = async (filter, update) => {
    const allowed = filter.status.$in ? filter.status.$in.includes(milestone.status) : filter.status === milestone.status;
    if (!allowed) return null;
    Object.assign(milestone, update.$set);
    events.push(update.$push.notificationOutbox);
    return milestone;
  };
  User.exists = async () => ({ _id: collaborator });
  AuditLog.create = async () => ({});
  const params = { id: String(milestone._id) };
  const viewerResponse = response();
  await submitMilestone({ user: { _id: viewer, role: 'sales' }, params }, viewerResponse);
  assert.equal(viewerResponse.statusCode, 404);
  const submitted = response();
  await submitMilestone({ user: { _id: owner, role: 'manager' }, params }, submitted);
  assert.equal(milestone.status, 'review');
  assert.equal(events.length, 1);
  assert.equal(events[0].metadata.type, 'milestone.review');
  assert.deepEqual(new Set(events[0].recipients.map(String)), new Set([String(collaborator), String(viewer)]));
  const denied = response();
  await approveMilestone({ user: { _id: viewer, role: 'sales' }, params }, denied);
  assert.equal(denied.statusCode, 403);
  const approved = response();
  await approveMilestone({ user: { _id: collaborator, role: 'sales' }, params }, approved);
  assert.equal(milestone.status, 'completed');
  assert.equal(events.length, 2);
  assert.equal(events[1].metadata.type, 'milestone.completed');
  assert.deepEqual(new Set(events[1].recipients.map(String)), new Set([String(owner), String(viewer)]));
  const duplicate = response();
  await approveMilestone({ user: { _id: collaborator, role: 'sales' }, params }, duplicate);
  assert.equal(duplicate.statusCode, 409);
  assert.equal(events.length, 2);
});

test('milestones need another active owner or collaborator and can be returned with a correction note', async () => {
  const owner = new mongoose.Types.ObjectId();
  const collaborator = new mongoose.Types.ObjectId();
  const project = { _id: new mongoose.Types.ObjectId(), name: 'Catalogue', owner, members: [collaborator], viewers: [] };
  const milestone = { _id: new mongoose.Types.ObjectId(), project: project._id, name: 'Ready', status: 'active', populate: async () => {} };
  Milestone.findById = async () => milestone;
  Project.findOne = async () => project;
  Milestone.findOneAndUpdate = async (filter, update) => {
    const allowed = filter.status.$in ? filter.status.$in.includes(milestone.status) : filter.status === milestone.status;
    if (!allowed) return null;
    Object.assign(milestone, update.$set);
    milestone.reviewRejections = [...(milestone.reviewRejections || []), ...(update.$push?.reviewRejections ? [update.$push.reviewRejections] : [])];
    return milestone;
  };
  AuditLog.create = async () => ({});
  let ownerActive = false;
  User.exists = async (filter) => {
    const candidateIds = filter._id?.$in || [filter._id];
    return candidateIds.some((id) => String(id) === String(collaborator) || (ownerActive && String(id) === String(owner))) ? { _id: collaborator } : null;
  };
  const params = { id: String(milestone._id) };

  const noApprover = response();
  await submitMilestone({ user: { _id: collaborator, role: 'sales' }, params }, noApprover);
  assert.equal(noApprover.statusCode, 409);

  ownerActive = true;
  const collaboratorSubmission = response();
  await submitMilestone({ user: { _id: collaborator, role: 'sales' }, params }, collaboratorSubmission);
  assert.equal(collaboratorSubmission.statusCode, 200);
  const ownerDecline = response();
  await declineMilestone({ user: { _id: owner, role: 'manager' }, params, body: { comment: 'Please revise.' } }, ownerDecline);
  assert.equal(ownerDecline.statusCode, 200);
  await submitMilestone({ user: { _id: collaborator, role: 'sales' }, params }, response());
  const ownerApproval = response();
  await approveMilestone({ user: { _id: owner, role: 'manager' }, params }, ownerApproval);
  assert.equal(ownerApproval.statusCode, 200);
  milestone.status = 'active';

  const submitted = response();
  await submitMilestone({ user: { _id: owner, role: 'manager' }, params }, submitted);
  assert.equal(milestone.status, 'review');

  const selfApproval = response();
  await approveMilestone({ user: { _id: owner, role: 'manager' }, params }, selfApproval);
  assert.equal(selfApproval.statusCode, 403);

  const declined = response();
  await declineMilestone({ user: { _id: collaborator, role: 'sales' }, params, body: { comment: 'Please attach the signed final file.' } }, declined);
  assert.equal(declined.statusCode, 200);
  assert.equal(milestone.status, 'active');
  assert.equal(milestone.reviewRejections.at(-1).comment, 'Please attach the signed final file.');
});

test('stale milestone decisions cannot affect a resubmission', async () => {
  const owner = new mongoose.Types.ObjectId();
  const submitter = new mongoose.Types.ObjectId();
  const oldVersion = new mongoose.Types.ObjectId();
  const newVersion = new mongoose.Types.ObjectId();
  const milestone = { _id: new mongoose.Types.ObjectId(), project: new mongoose.Types.ObjectId(), name: 'Ready', status: 'review', submittedBy: submitter, reviewVersion: oldVersion };
  Milestone.findById = async () => ({ ...milestone });
  Project.findOne = async () => ({ _id: milestone.project, name: 'Project', owner, members: [submitter] });
  User.exists = async () => true;
  let writes = 0;
  Milestone.findOneAndUpdate = async (filter) => {
    assert.equal(String(filter.reviewVersion), String(oldVersion));
    if (String(filter.reviewVersion) !== String(newVersion)) return null;
    writes += 1;
    return milestone;
  };
  const request = { user: { _id: owner, role: 'manager' }, params: { id: String(milestone._id) }, body: { comment: 'Please revise' } };
  const approval = response();
  await approveMilestone(request, approval);
  const decline = response();
  await declineMilestone(request, decline);
  assert.equal(approval.statusCode, 409);
  assert.equal(decline.statusCode, 409);
  assert.equal(writes, 0);
});
