import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { createDepartment, createProject, createMilestone, getProject, listProjects, listProjectPeople, updateProject } from '../src/controllers/project.controller.js';
import { Department } from '../src/models/department.model.js';
import { User } from '../src/models/user.model.js';
import { Project } from '../src/models/project.model.js';
import { Milestone } from '../src/models/milestone.model.js';
import { AuditLog } from '../src/models/audit-log.model.js';
import { createAttachmentToken } from '../src/services/upload.service.js';
import mongoose from 'mongoose';

const originalFind = User.findOne;
const originalCreate = Department.create;
const originals = { find: User.find, departmentFind: Department.findOne, projectFind: Project.findOne, projectList: Project.find, projectCount: Project.countDocuments, projectCreate: Project.create, milestoneCreate: Milestone.create, auditCreate: AuditLog.create };
afterEach(() => { User.findOne = originalFind; Department.create = originalCreate; User.find = originals.find; Department.findOne = originals.departmentFind; Project.findOne = originals.projectFind; Project.find = originals.projectList; Project.countDocuments = originals.projectCount; Project.create = originals.projectCreate; Milestone.create = originals.milestoneCreate; AuditLog.create = originals.auditCreate; });

function response() {
  return { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}

test('project detail and filtered listing retain record-level scope', async () => {
  const actor = new mongoose.Types.ObjectId();
  const projectId = new mongoose.Types.ObjectId();
  let detailFilter;
  Project.findOne = (filter) => { detailFilter = filter; return { populate() { return this; }, then(resolve) { resolve(null); } }; };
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
    assert.equal(denied.statusCode, 404);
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
  User.findOne = async () => ({ _id: managerId });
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
  User.findOne = async () => ({ _id: new mongoose.Types.ObjectId() });
  Department.create = async () => { const error = new Error('duplicate'); error.code = 11000; throw error; };
  const duplicate = response();
  await createDepartment({ user: { role: 'admin' }, body: { name: 'Sales', code: 'SALES', manager: String(new mongoose.Types.ObjectId()) } }, duplicate);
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
