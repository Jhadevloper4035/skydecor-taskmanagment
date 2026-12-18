import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { afterEach, test } from 'node:test';
import mongoose from 'mongoose';
import { addTaskNote, createTask, delegateTask, deleteTask, getMyCompletionSummary, getProjectTaskSummary, getTask, listArchivedTasks, listReviewQueue, listTaskAssignees, listTaskParticipants, listTaskLeaderboard, listTasks, rejectTask, restoreTask, submitTaskForReview, taskNoteRecipientIds, updateTask } from '../src/controllers/task.controller.js';
import { AuditLog } from '../src/models/audit-log.model.js';
import { Milestone } from '../src/models/milestone.model.js';
import { Notification } from '../src/models/notification.model.js';
import { Project } from '../src/models/project.model.js';
import { Task } from '../src/models/task.model.js';
import { User } from '../src/models/user.model.js';
import { createAttachmentToken } from '../src/services/upload.service.js';

const originalTaskFind = Task.find;
const originalCountDocuments = Task.countDocuments;
const originalDistinct = Task.distinct;
const originalTaskAggregate = Task.aggregate;
const originalTaskFindOne = Task.findOne;
const originalTaskExists = Task.exists;
const originalUserFind = User.find;
const originalUserAggregate = User.aggregate;
const originalUserFindOne = User.findOne;
const originalMilestoneFindOne = Milestone.findOne;
const originalMilestoneDistinct = Milestone.distinct;
const originalProjectFindOne = Project.findOne;
const originalProjectDistinct = Project.distinct;
const originalProjectExists = Project.exists;
const originalNotificationInsertMany = Notification.insertMany;
const originalConnectionReadyState = mongoose.connection.readyState;
const auditCreate = async (data) => Array.isArray(data) ? [{}] : ({});
AuditLog.create = auditCreate;

test('archived tasks are visible and restorable only by their creator, with admin read-only monitoring', async () => {
  let filter;
  Task.find = (query) => { filter = query; return { setOptions() { return this; }, sort() { return this; }, limit: async () => [] }; };
  await listArchivedTasks({ user: { _id: 'creator-1', role: 'sales' } }, res());
  assert.equal(filter.createdBy, 'creator-1');
  await listArchivedTasks({ user: { _id: 'admin-1', role: 'admin' } }, res());
  assert.equal(filter.createdBy, undefined);
  let restoreFilter;
  const task = { _id: 'task-1', archivedAt: new Date(), activity: [], save: async () => {} };
  Task.findOne = (query) => { restoreFilter = query; return { setOptions: async () => task }; };
  const denied = res();
  await restoreTask({ user: { _id: 'admin-1', role: 'admin' }, params: { id: 'task-1' } }, denied);
  assert.equal(denied.statusCode, 403);
  const restored = res();
  await restoreTask({ user: { _id: 'creator-1', role: 'sales' }, params: { id: 'task-1' } }, restored);
  assert.equal(restored.statusCode, 200);
  assert.equal(restoreFilter.createdBy, 'creator-1');
  assert.equal(task.archivedAt, undefined);
});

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

test('task list rejects invalid priority filters', async () => {
  const response = res();
  await listTasks({ user: { _id: 'manager-1', role: 'manager' }, query: { priority: 'invalid' } }, response);
  assert.equal(response.statusCode, 400);
});

test('task creation returns the original task for a retry and rejects a changed request', async () => {
  const body = { title: 'Prepare report', assignee: 'member-1' };
  const hash = createHash('sha256').update(JSON.stringify(body)).digest('hex');
  const task = { _id: 'task-1', title: body.title, creationRequestHash: hash, populate: async () => {} };
  Task.findOne = () => ({ setOptions() { return this; }, select: async () => task });
  const request = { user: { _id: 'manager-1', role: 'manager' }, body, get: () => 'retry-key-123456789' };
  const retry = res();
  await createTask(request, retry);
  assert.equal(retry.statusCode, 200);
  assert.equal(retry.body.data._id, 'task-1');
  const changed = res();
  await createTask({ ...request, body: { ...body, title: 'Different task' } }, changed);
  assert.equal(changed.statusCode, 409);
});

test('task list supports pagination without a project filter', async () => {
  let offset;
  let pageSize;
  Task.find = () => ({ populate() { return this; }, sort() { return this; }, skip(value) { offset = value; return this; }, limit(value) { pageSize = value; return Promise.resolve([]); } });
  Task.countDocuments = async () => 250;
  const response = res();
  await listTasks({ user: { _id: 'admin-1', role: 'admin' }, query: { page: '2' } }, response);
  assert.equal(offset, 100);
  assert.deepEqual(response.body.meta, { page: 2, total: 250, limit: 100 });
  const smallerPage = res();
  await listTasks({ user: { _id: 'admin-1', role: 'admin' }, query: { page: '2', limit: '20' } }, smallerPage);
  assert.equal(offset, 20);
  assert.equal(pageSize, 20);
  assert.deepEqual(smallerPage.body.meta, { page: 2, total: 250, limit: 20 });
  for (const limit of ['0', '101', '1.5', 'invalid']) {
    const invalidLimit = res();
    await listTasks({ user: { _id: 'admin-1', role: 'admin' }, query: { page: '1', limit } }, invalidLimit);
    assert.equal(invalidLimit.statusCode, 400);
  }
  const missingPage = res();
  await listTasks({ user: { _id: 'admin-1', role: 'admin' }, query: { limit: '20' } }, missingPage);
  assert.equal(missingPage.statusCode, 400);
  const invalid = res();
  await listTasks({ user: { _id: 'admin-1', role: 'admin' }, query: { page: '0' } }, invalid);
  assert.equal(invalid.statusCode, 400);
});

test('paginated task list includes completed tasks and can filter them', async () => {
  const filters = [];
  Task.find = (filter) => { filters.push(filter); return { populate() { return this; }, sort() { return this; }, skip() { return this; }, limit() { return Promise.resolve([]); } }; };
  Task.countDocuments = async (filter) => { assert.equal(filter.archivedAt, null); return 1; };
  for (const query of [{ page: '1' }, { page: '1', status: 'Done' }]) {
    const response = res();
    await listTasks({ user: { _id: 'admin-1', role: 'admin' }, query }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.meta.total, 1);
  }
  assert.equal(filters[0].status, undefined);
  assert.equal(filters[1].status, 'Done');
  const invalid = res();
  await listTasks({ user: { _id: 'admin-1', role: 'admin' }, query: { status: { $ne: 'Done' } } }, invalid);
  assert.equal(invalid.statusCode, 400);
});

test('project task tracking enforces project and task visibility and paginates', async () => {
  const actor = new mongoose.Types.ObjectId();
  const project = new mongoose.Types.ObjectId();
  Project.findOne = async () => ({ _id: project, owner: actor, members: [] });
  User.find = () => ({ select() { return this; }, limit: async () => [] });
  let filter;
  let offset;
  Task.find = (value) => {
    filter = value;
    return { populate() { return this; }, sort() { return this; }, skip(value) { offset = value; return this; }, limit() { return Promise.resolve([]); } };
  };
  Task.countDocuments = async (value) => { assert.deepEqual(value, filter); return 101; };
  const response = res();
  await listTasks({ user: { _id: actor, role: 'manager' }, query: { project: String(project), page: '2' } }, response);
  assert.equal(response.statusCode, 200);
  assert.equal(filter.project, String(project));
  assert.equal(filter.archivedAt, null);
  assert.ok(filter.$or.some((scope) => scope.accountableOwner === actor));
  assert.equal(offset, 100);
  assert.deepEqual(response.body.meta, { page: 2, total: 101, limit: 100 });
  Project.findOne = async () => ({ _id: project, owner: new mongoose.Types.ObjectId(), members: [] });
  const denied = res();
  await listTasks({ user: { _id: actor, role: 'manager' }, query: { project: String(project) } }, denied);
  assert.equal(denied.statusCode, 404);
});

test('project summary applies task visibility to every count and assignee query', async () => {
  const actor = new mongoose.Types.ObjectId();
  const project = new mongoose.Types.ObjectId();
  Project.findOne = async () => ({ _id: project, owner: actor, members: [] });
  User.find = (filter) => filter.$or
    ? { select() { return this; }, limit: async () => [] }
    : { select() { return this; }, sort: async () => [] };
  const counts = [10, 4, 2, 3, 1];
  const filters = [];
  Task.countDocuments = async (filter) => { filters.push(filter); return counts[filters.length - 1]; };
  Task.distinct = async (field, filter) => { assert.equal(field, 'assignee'); filters.push(filter); return []; };
  const first = new mongoose.Types.ObjectId();
  const second = new mongoose.Types.ObjectId();
  const cancelled = new mongoose.Types.ObjectId();
  Milestone.distinct = async () => [first, second, new mongoose.Types.ObjectId()];
  Task.aggregate = async (pipeline) => {
    assert.equal(String(pipeline[0].$match.project), String(project));
    assert.ok(pipeline[0].$match.$or.some((scope) => String(scope.accountableOwner) === String(actor)));
    return [{ _id: first, total: 2, completed: 1 }, { _id: second, total: 4, completed: 4 }, { _id: cancelled, total: 1, completed: 1 }];
  };
  const result = res();
  await getProjectTaskSummary({ user: { _id: actor, role: 'manager' }, params: { projectId: String(project) } }, result);
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.data.open, 6);
  assert.equal(result.body.data.overdue, 2);
  assert.equal(result.body.data.completedOnTime, 3);
  assert.equal(result.body.data.milestoneProgress.length, 2);
  assert.equal(result.body.data.projectProgress, 50);
  for (const filter of filters) {
    assert.equal(String(filter.project), String(project));
    assert.equal(filter.archivedAt, null);
    assert.ok(filter.$or.some((scope) => scope.accountableOwner === actor));
  }
  Project.findOne = async () => null;
  const denied = res();
  await getProjectTaskSummary({ user: { _id: actor, role: 'manager' }, params: { projectId: String(project) } }, denied);
  assert.equal(denied.statusCode, 404);
});

test('completion summary is restricted to the signed-in manager and compares deadlines', async () => {
  const managerId = new mongoose.Types.ObjectId();
  let pipeline;
  Task.aggregate = async (query) => { pipeline = query; return [{ onTime: 2, late: 1 }]; };
  const response = res();
  await getMyCompletionSummary({ user: { _id: managerId, role: 'manager' } }, response);
  assert.deepEqual(pipeline[0].$match, { assignee: managerId, status: 'Done', archivedAt: null, dueDate: { $type: 'date' }, completedAt: { $type: 'date' } });
  assert.deepEqual(pipeline[1].$group.onTime.$sum.$cond[0], { $lte: ['$completedAt', '$dueDate'] });
  assert.deepEqual(pipeline[1].$group.late.$sum.$cond[0], { $gt: ['$completedAt', '$dueDate'] });
  assert.deepEqual(response.body.data, { onTime: 2, late: 1 });
});

test('completion summary denies other roles and handles no completed tasks', async () => {
  const denied = res();
  await getMyCompletionSummary({ user: { role: 'director' } }, denied);
  assert.equal(denied.statusCode, 403);
  Task.aggregate = async () => [];
  const empty = res();
  await getMyCompletionSummary({ user: { _id: new mongoose.Types.ObjectId(), role: 'manager' } }, empty);
  assert.deepEqual(empty.body.data, { onTime: 0, late: 0 });
});

afterEach(() => {
  Task.find = originalTaskFind;
  Task.countDocuments = originalCountDocuments;
  Task.distinct = originalDistinct;
  Task.aggregate = originalTaskAggregate;
  Task.findOne = originalTaskFindOne;
  Task.exists = originalTaskExists;
  User.find = originalUserFind;
  User.aggregate = originalUserAggregate;
  User.findOne = originalUserFindOne;
  Milestone.findOne = originalMilestoneFindOne;
  Milestone.distinct = originalMilestoneDistinct;
  Project.findOne = originalProjectFindOne;
  Project.distinct = originalProjectDistinct;
  Project.exists = originalProjectExists;
  Notification.insertMany = originalNotificationInsertMany;
  mongoose.connection.readyState = originalConnectionReadyState;
  AuditLog.create = auditCreate;
});

test('new tasks get random 6-digit ticket numbers', async () => {
  const userId = new mongoose.Types.ObjectId();
  let existsQuery;
  Task.exists = async (query) => {
    existsQuery = query;
    return null;
  };

  const task = new Task({ title: 'Ticketed task', assignee: userId, createdBy: userId });
  await task.validate();

  assert.match(task.ticketNumber, /^T-\d{6}$/);
  assert.deepEqual(existsQuery, { ticketNumber: task.ticketNumber });
});

test('superadmin can create rich task for active non-superadmin user', async () => {
  const adminId = new mongoose.Types.ObjectId();
  const assigneeId = new mongoose.Types.ObjectId();
  let userQuery;
  let saved;
  const attachment = {
    key: 'uploads/document/test.pdf',
    checksum: 'abc123',
    url: 'https://evil.example/payload',
    originalName: 'spec.pdf',
  };
  attachment.attachmentToken = createAttachmentToken(attachment);
  User.findOne = async (filter) => {
    userQuery = filter;
    return { _id: assigneeId, role: 'manager', status: 'active' };
  };
  const originalSave = Task.prototype.save;
  const originalPopulate = Task.prototype.populate;
  Task.prototype.save = async function save() {
    saved = this;
  };
  Task.prototype.populate = async () => {};

  try {
    const response = res();
    await createTask(
      {
        user: { _id: adminId, role: 'admin' },
        body: {
          title: 'Implement JWT refresh-token rotation',
          description: 'Replace each refresh token after use',
          acceptanceCriteria: 'Old tokens cannot be reused',
          assignee: assigneeId,
          priority: 'High',
          status: 'To Do',
          labels: 'backend, authentication, security',
          attachments: [attachment],
          estimate: '5 points',
        },
      },
      response,
    );

    assert.equal(response.statusCode, 201);
    assert.deepEqual(userQuery, { _id: assigneeId, status: 'active', role: { $ne: 'admin' } });
    assert.equal(saved.title, 'Implement JWT refresh-token rotation');
    assert.deepEqual(saved.labels, ['backend', 'authentication', 'security']);
    assert.equal(saved.attachments[0].originalName, 'spec.pdf');
    assert.equal(saved.attachments[0].checksum, 'abc123');
    assert.equal(saved.attachments[0].url, undefined);
    assert.notEqual(response.body.data.attachments[0].url, 'https://evil.example/payload');
    assert.ok(response.body.data.attachments[0].attachmentToken);
    assert.equal(String(saved.accountableOwner), String(adminId));
    assert.equal(saved.assignments[0].action, 'assigned');
    assert.equal(saved.activity[0].type, 'created');
  } finally {
    Task.prototype.save = originalSave;
    Task.prototype.populate = originalPopulate;
  }
});

test('task attachments require backend-issued upload token', async () => {
  const adminId = new mongoose.Types.ObjectId();
  const assigneeId = new mongoose.Types.ObjectId();
  let saved;
  User.findOne = async () => ({ _id: assigneeId, role: 'manager', status: 'active' });
  const originalSave = Task.prototype.save;
  const originalPopulate = Task.prototype.populate;
  Task.prototype.save = async function save() {
    saved = this;
  };
  Task.prototype.populate = async () => {};

  try {
    const response = res();
    await assert.rejects(createTask(
      {
        user: { _id: adminId, role: 'admin' },
        body: {
          title: 'Fake attachment',
          assignee: assigneeId,
          attachments: [{ key: 'uploads/document/guessed.pdf', checksum: 'guess', attachmentToken: 'bad', url: 'https://evil.example' }],
        },
      },
      response,
    ), { statusCode: 400 });
    assert.equal(saved, undefined);
  } finally {
    Task.prototype.save = originalSave;
    Task.prototype.populate = originalPopulate;
  }
});

test('reassignment is blocked until a pending review is decided', async () => {
  const task = { _id: 'task-1', createdBy: 'owner-1', accountableOwner: 'owner-1', assignee: 'member-1', status: 'Review' };
  Task.findOne = async () => task;
  User.find = () => ({ select() { return this; }, limit: async () => [] });
  const response = res();
  await updateTask({ user: { _id: 'owner-1', role: 'manager' }, params: { id: 'task-1' }, body: { assignee: 'member-2' } }, response);
  assert.equal(response.statusCode, 409);
  assert.equal(task.assignee, 'member-1');
});

test('a legacy submission from a previous assignee cannot be approved', async () => {
  const task = { _id: 'task-1', createdBy: 'owner-1', accountableOwner: 'owner-1', assignee: 'member-2', status: 'Review', reviewSubmissions: [{ submittedBy: 'member-1', decision: 'pending' }] };
  Task.findOne = async () => task;
  User.find = () => ({ select() { return this; }, limit: async () => [] });
  const response = res();
  await updateTask({ user: { _id: 'owner-1', role: 'manager' }, params: { id: 'task-1' }, body: { status: 'Done' } }, response);
  assert.equal(response.statusCode, 409);
  assert.equal(task.reviewSubmissions[0].decision, 'pending');
});

test('task saves include a version check for submissions and reassignment', () => {
  const user = new mongoose.Types.ObjectId();
  const initial = new Task({ title: 'Task', assignee: user, createdBy: user, status: 'In Progress' }).toObject();
  initial.__v = 3;
  for (const change of ['submission', 'reassignment']) {
    const task = Task.hydrate(initial);
    if (change === 'submission') {
      task.status = 'Review';
      task.reviewSubmissions.push({ description: 'Submitted work', submittedBy: user });
    } else {
      task.assignee = new mongoose.Types.ObjectId();
      task.assignments.push({ action: 'reassigned', assignee: task.assignee, actor: user });
    }
    const [filter] = task.$__delta();
    assert.equal(filter.__v, 3);
  }
});

test('child task responses hide inaccessible parent details and old parent-title history', async () => {
  const parentId = new mongoose.Types.ObjectId();
  let calls = 0;
  const task = { _id: 'child', parentTask: parentId, activity: [{ type: 'delegated', details: 'Delegated from parent task "Confidential"' }], populate: async () => {} };
  Task.findOne = () => ++calls === 1 ? Promise.resolve(task) : { select() { return this; }, lean: async () => null };
  const response = res();
  await getTask({ user: { _id: 'admin-1', role: 'admin' }, params: { id: 'child' } }, response);
  assert.equal(response.body.data.parentTask, undefined);
  assert.equal(response.body.data.activity[0].details, 'Delegated task created');
});

test('invalid submission attachments fail before the task is changed', async () => {
  const task = { _id: 'task-1', assignee: 'member-1', status: 'In Progress', reviewSubmissions: [], save: async () => { throw new Error('unexpected save'); } };
  Task.findOne = async () => task;
  User.find = () => ({ select() { return this; }, limit: async () => [] });
  await assert.rejects(submitTaskForReview({ user: { _id: 'member-1', role: 'sales' }, params: { id: 'task-1' }, body: { description: 'Evidence', attachments: [{ key: 'uploads/bad', attachmentToken: 'invalid' }] } }, res()), { statusCode: 400 });
  assert.equal(task.status, 'In Progress');
  assert.deepEqual(task.reviewSubmissions, []);
});

test('new tasks cannot bypass review by starting as done', async () => {
  const response = res();
  await createTask(
    { user: { _id: 'admin-1', role: 'admin' }, body: { title: 'Already complete', assignee: 'manager-1', status: 'Done' } },
    response,
  );

  assert.equal(response.statusCode, 400);
  assert.equal(response.body.error.message, 'New tasks must be approved after review before completion');
});

test('new tasks cannot start in review without an assignee submission', async () => {
  const response = res();
  await createTask({ user: { _id: 'manager-1', role: 'manager' }, body: { title: 'Review task', assignee: 'sales-1', status: 'Review' } }, response);
  assert.equal(response.statusCode, 400);
  assert.equal(response.body.error.message, 'The assignee must submit work before review');
});

test('task project and milestone references are validated and stored', async () => {
  const adminId = new mongoose.Types.ObjectId();
  const assigneeId = new mongoose.Types.ObjectId();
  const projectId = new mongoose.Types.ObjectId();
  const departmentId = new mongoose.Types.ObjectId();
  const milestoneId = new mongoose.Types.ObjectId();
  let saved;
  User.find = () => ({ select() { return this; }, limit: async () => [{ _id: assigneeId }] });
  Project.findOne = async () => ({ _id: projectId, department: departmentId, owner: adminId, members: [assigneeId] });
  Milestone.findOne = async () => ({ _id: milestoneId, project: projectId, status: 'active' });
  const originalSave = Task.prototype.save;
  const originalPopulate = Task.prototype.populate;
  Task.prototype.save = async function save() { saved = this; };
  Task.prototype.populate = async () => {};

  try {
    const response = res();
    await createTask(
      { user: { _id: adminId, role: 'admin' }, body: { title: 'Project task', assignee: assigneeId, project: projectId, milestone: milestoneId } },
      response,
    );
    assert.equal(response.statusCode, 201);
    assert.equal(String(saved.project), String(projectId));
    assert.equal(String(saved.department), String(departmentId));
    assert.equal(String(saved.milestone), String(milestoneId));
  } finally {
    Task.prototype.save = originalSave;
    Task.prototype.populate = originalPopulate;
  }
});

test('project viewers cannot create project tasks while collaborators can', async () => {
  const actor = new mongoose.Types.ObjectId();
  const assignee = new mongoose.Types.ObjectId();
  const projectId = new mongoose.Types.ObjectId();
  const owner = new mongoose.Types.ObjectId();
  User.find = () => ({ select() { return this; }, limit: async () => [{ _id: assignee, role: 'team-lead' }] });
  Project.findOne = async () => ({ _id: projectId, owner, members: [], viewers: [actor] });
  const denied = res();
  await createTask({ user: { _id: actor, role: 'manager' }, body: { title: 'Test', assignee, project: projectId } }, denied);
  assert.equal(denied.statusCode, 403);
  Project.findOne = async () => ({ _id: projectId, owner, members: [actor, assignee], viewers: [] });
  const originalSave = Task.prototype.save;
  const originalPopulate = Task.prototype.populate;
  Task.prototype.save = async () => {};
  Task.prototype.populate = async () => {};
  try {
    const allowed = res();
    await createTask({ user: { _id: actor, role: 'sales' }, body: { title: 'Test', assignee, project: projectId } }, allowed);
    assert.equal(allowed.statusCode, 201);
  } finally { Task.prototype.save = originalSave; Task.prototype.populate = originalPopulate; }
});

test('project task assignees must be active project collaborators or the owner', async () => {
  const actor = new mongoose.Types.ObjectId();
  const owner = new mongoose.Types.ObjectId();
  const inactive = new mongoose.Types.ObjectId();
  const outsider = new mongoose.Types.ObjectId();
  const projectId = new mongoose.Types.ObjectId();
  Project.findOne = async () => ({ _id: projectId, owner, members: [actor, inactive], viewers: [outsider] });
  User.find = (filter) => ({ select() { return this; }, limit: async () => filter._id.$in.filter((id) => String(id) !== String(inactive)).map((_id) => ({ _id })) });
  const request = { user: { _id: actor, role: 'sales' }, body: { title: 'Project task', project: projectId } };
  for (const assignee of [inactive, outsider, new mongoose.Types.ObjectId()]) {
    const result = res();
    await createTask({ ...request, body: { ...request.body, assignee } }, result);
    assert.equal(result.statusCode, 400);
  }
});

test('project task creator cannot assign a new or delegated task to themselves', async () => {
  const actor = new mongoose.Types.ObjectId();
  const projectId = new mongoose.Types.ObjectId();
  const parentId = new mongoose.Types.ObjectId();
  Project.findOne = async () => ({ _id: projectId, owner: actor, members: [] });
  User.find = (filter) => ({ select() { return this; }, limit: async () => filter._id?.$in ? [{ _id: actor }] : [] });
  const body = { title: 'Project task', project: String(projectId), assignee: String(actor) };
  const created = res();
  await createTask({ user: { _id: actor, role: 'manager' }, body }, created);
  assert.equal(created.statusCode, 400);
  assert.match(created.body.error.message, /creator cannot be the assignee/);
  Task.findOne = async () => ({ _id: parentId, project: projectId, assignee: actor, status: 'To Do' });
  const delegated = res();
  await delegateTask({ user: { _id: actor, role: 'manager' }, params: { id: String(parentId) }, body }, delegated);
  assert.equal(delegated.statusCode, 400);
  assert.match(delegated.body.error.message, /creator cannot be the assignee/);
});

test('project task cannot be reassigned to its creator', async () => {
  const creator = new mongoose.Types.ObjectId();
  const assignee = new mongoose.Types.ObjectId();
  const projectId = new mongoose.Types.ObjectId();
  Task.findOne = async () => ({ _id: 'task-1', project: projectId, createdBy: creator, accountableOwner: creator, assignee, status: 'To Do' });
  Project.findOne = async () => ({ _id: projectId, owner: creator, members: [assignee] });
  User.find = () => ({ select() { return this; }, limit: async () => [] });
  const result = res();
  await updateTask({ user: { _id: creator, role: 'manager' }, params: { id: 'task-1' }, body: { assignee: String(creator) } }, result);
  assert.equal(result.statusCode, 400);
  assert.match(result.body.error.message, /creator cannot be the assignee/);
});

test('project task reassignment cannot select someone outside the project', async () => {
  const actor = new mongoose.Types.ObjectId();
  const assignee = new mongoose.Types.ObjectId();
  const outsider = new mongoose.Types.ObjectId();
  const projectId = new mongoose.Types.ObjectId();
  const task = { _id: new mongoose.Types.ObjectId(), project: projectId, createdBy: actor, accountableOwner: actor, assignee, status: 'To Do', activity: [], assignments: [], save: async () => {}, populate: async () => {} };
  Task.findOne = async () => task;
  Project.findOne = async () => ({ _id: projectId, owner: actor, members: [assignee], viewers: [outsider] });
  User.find = () => ({ select() { return this; }, limit: async () => [] });
  const result = res();
  await updateTask({ user: { _id: actor, role: 'manager' }, params: { id: String(task._id) }, body: { assignee: String(outsider) } }, result);
  assert.equal(result.statusCode, 400);
  assert.equal(String(task.assignee), String(assignee));
});

test('delegated project tasks cannot be assigned outside the project', async () => {
  const actor = new mongoose.Types.ObjectId();
  const outsider = new mongoose.Types.ObjectId();
  const projectId = new mongoose.Types.ObjectId();
  const parent = { _id: new mongoose.Types.ObjectId(), project: projectId, assignee: actor, status: 'To Do' };
  Task.findOne = async () => parent;
  Project.findOne = async () => ({ _id: projectId, owner: actor, members: [], viewers: [outsider] });
  User.find = () => ({ select() { return this; }, limit: async () => [] });
  const result = res();
  await delegateTask({ user: { _id: actor, role: 'manager' }, params: { id: String(parent._id) }, body: { title: 'Delegated work', assignee: outsider } }, result);
  assert.equal(result.statusCode, 400);
});

test('assignees exclude superadmin profiles', async () => {
  let query;
  User.find = (filter) => {
    query = filter;
    return {
      select() {
        return this;
      },
      sort() {
        return this;
      },
      limit() {
        return Promise.resolve([]);
      },
    };
  };

  await listTaskAssignees({ user: { _id: 'admin-1', role: 'admin' } }, res());

  assert.deepEqual(query, { status: 'active', role: { $ne: 'admin' } });
});

test('leadership assignee list is limited to direct configured reports', async () => {
  let query;
  User.find = (filter) => {
    query = filter;
    return {
      select() {
        return this;
      },
      sort() {
        return this;
      },
      limit() {
        return Promise.resolve([]);
      },
    };
  };

  await listTaskAssignees({ user: { _id: 'director-1', role: 'director' } }, res());

  assert.deepEqual(query, directReportQuery('director-1'));
});

test('director cannot assign a task outside their direct reports', async () => {
  let query;
  User.find = (filter) => {
    query = filter;
    return { select() { return this; }, limit() { return Promise.resolve([]); } };
  };

  const response = res();
  await createTask(
    { user: { _id: 'director-1', role: 'director' }, body: { title: 'Outside branch task', assignee: 'other-manager' } },
    response,
  );

  assert.equal(response.statusCode, 400);
  assert.deepEqual(query, directReportQuery('director-1'));
});

test('manager and team lead assignee lists are limited to their direct teams', async () => {
  const queries = [];
  User.find = (filter) => {
    queries.push(filter);
    return {
      select() {
        return this;
      },
      sort() {
        return this;
      },
      limit() {
        return Promise.resolve([]);
      },
    };
  };

  await listTaskAssignees({ user: { _id: 'manager-1', role: 'manager' } }, res());
  await listTaskAssignees({ user: { _id: 'lead-1', role: 'team-lead' } }, res());

  assert.deepEqual(queries, [directReportQuery('manager-1'), directReportQuery('lead-1')]);
});

test('participant choices include active same-level peers without changing assignee choices', async () => {
  for (const [role, reportRole] of [['director', 'manager'], ['manager', 'team-lead']]) {
    const actor = new mongoose.Types.ObjectId();
    const report = { _id: new mongoose.Types.ObjectId(), role: reportRole, name: 'Report' };
    const peer = { _id: new mongoose.Types.ObjectId(), role, name: 'Peer' };
    User.find = (filter) => ({
      select() { return this; }, sort() { return this; },
      limit() {
        if (filter.$or) return Promise.resolve([report]);
        assert.equal(filter.status, 'active');
        assert.equal(filter.role, role);
        assert.equal(filter._id.$ne, actor);
        return Promise.resolve([peer]);
      },
    });
    const participants = res();
    await listTaskParticipants({ user: { _id: actor, role } }, participants);
    assert.deepEqual(participants.body.data.map((person) => person.name), ['Peer', 'Report']);
    const assignees = res();
    await listTaskAssignees({ user: { _id: actor, role } }, assignees);
    assert.deepEqual(assignees.body.data.map((person) => person.name), ['Report']);
  }
});

test('task sharing permits active same-role peers and rejects other users', async () => {
  const actor = new mongoose.Types.ObjectId();
  const assignee = new mongoose.Types.ObjectId();
  const peer = new mongoose.Types.ObjectId();
  const outsider = new mongoose.Types.ObjectId();
  User.find = () => ({ select() { return this; }, limit: async () => [{ _id: assignee, role: 'team-lead' }] });
  User.findOne = async (filter) => String(filter._id) === String(peer) && filter.status === 'active' && filter.role === 'manager' ? { _id: peer, role: 'manager' } : null;
  const originalSave = Task.prototype.save;
  const originalPopulate = Task.prototype.populate;
  let saved;
  Task.prototype.save = async function save() { saved = this; };
  Task.prototype.populate = async () => {};
  try {
    const allowed = res();
    await createTask({ user: { _id: actor, role: 'manager' }, body: { title: 'Shared', assignee, collaborators: [String(peer)], accessUsers: [String(peer)] } }, allowed);
    assert.equal(allowed.statusCode, 201);
    assert.equal(String(saved.collaborators[0]), String(peer));
    assert.equal(String(saved.accessUsers[0]), String(peer));
    const denied = res();
    await createTask({ user: { _id: actor, role: 'manager' }, body: { title: 'Outside', assignee, accessUsers: [String(outsider)] } }, denied);
    assert.equal(denied.statusCode, 400);
  } finally {
    Task.prototype.save = originalSave;
    Task.prototype.populate = originalPopulate;
  }
});

test('leadership assignee lists only include the next role in the reporting ladder', async () => {
  const cases = [
    { user: { _id: 'director-1', role: 'director' }, allowedRole: 'manager', excludedRole: 'team-lead' },
    { user: { _id: 'manager-1', role: 'manager' }, allowedRole: 'team-lead', excludedRole: 'sales' },
    { user: { _id: 'lead-1', role: 'team-lead' }, allowedRole: 'sales', excludedRole: 'manager' },
  ];

  for (const { user, allowedRole, excludedRole } of cases) {
    User.find = () => ({
      select() {
        return this;
      },
      limit() {
        return Promise.resolve([
          { _id: 'allowed-1', name: 'Allowed', role: allowedRole },
          { _id: 'excluded-1', name: 'Excluded', role: excludedRole },
        ]);
      },
    });

    const response = res();
    await listTaskAssignees({ user }, response);
    assert.deepEqual(response.body.data.map((person) => person.role), [allowedRole]);
  }
});

test('leaders cannot assign tasks outside their level of the reporting ladder', async () => {
  const cases = [
    { user: { _id: 'director-1', role: 'director' }, assignee: { _id: 'lead-1', role: 'team-lead' } },
    { user: { _id: 'manager-1', role: 'manager' }, assignee: { _id: 'member-1', role: 'sales' } },
    { user: { _id: 'lead-1', role: 'team-lead' }, assignee: { _id: 'manager-1', role: 'manager' } },
  ];

  for (const { user, assignee } of cases) {
    User.find = () => ({
      select() {
        return this;
      },
      limit() {
        return Promise.resolve([assignee]);
      },
    });

    const response = res();
    await createTask({ user, body: { title: 'Invalid hierarchy assignment', assignee: assignee._id } }, response);
    assert.equal(response.statusCode, 400);
    assert.equal(response.body.error.message, 'Select an active user from your team');
  }
});

test('superadmin assignee list includes every active non-superadmin user', async () => {
  const manager = { _id: 'manager-1', role: 'manager' };
  const teamLead = { _id: 'lead-1', role: 'team-lead', manager: 'manager-1' };
  const member = { _id: 'member-1', role: 'sales', manager: 'lead-1' };
  User.find = () => ({
    select() {
      return this;
    },
    sort() {
      return this;
    },
    limit() {
      return Promise.resolve([manager, teamLead, member, { _id: 'orphan-1', role: 'sales' }]);
    },
  });

  const response = res();
  await listTaskAssignees({ user: { _id: 'admin-1', role: 'admin' } }, response);

  assert.deepEqual(response.body.data.map((user) => user._id), ['manager-1', 'lead-1', 'member-1', 'orphan-1']);
});

test('superadmin can assign a task to any active non-superadmin user', async () => {
  User.findOne = async () => ({ _id: 'orphan-1', role: 'sales', status: 'active' });
  const originalSave = Task.prototype.save;
  const originalPopulate = Task.prototype.populate;
  Task.prototype.save = async () => {};
  Task.prototype.populate = async () => {};

  try {
    const response = res();
    await createTask(
      { user: { _id: 'admin-1', role: 'admin' }, body: { title: 'Orphan task', assignee: 'orphan-1' } },
      response,
    );

    assert.equal(response.statusCode, 201);
  } finally {
    Task.prototype.save = originalSave;
    Task.prototype.populate = originalPopulate;
  }
});

test('team lead cannot assign a task outside their direct team', async () => {
  let query;
  User.find = (filter) => {
    query = filter;
    return { select() { return this; }, limit() { return Promise.resolve([]); } };
  };

  const response = res();
  await createTask(
    {
      user: { _id: 'lead-1', role: 'team-lead' },
      body: { title: 'Outside team task', assignee: 'other-user' },
    },
    response,
  );

  assert.equal(response.statusCode, 400);
  assert.deepEqual(query, directReportQuery('lead-1'));
});

test('manager cannot assign a task to another manager team lead', async () => {
  let query;
  User.find = (filter) => {
    query = filter;
    return { select() { return this; }, limit() { return Promise.resolve([]); } };
  };

  const response = res();
  await createTask(
    {
      user: { _id: 'manager-1', role: 'manager' },
      body: { title: 'Outside branch task', assignee: 'other-manager-lead' },
    },
    response,
  );

  assert.equal(response.statusCode, 400);
  assert.deepEqual(query, directReportQuery('manager-1'));
});

test('reassignment preserves the previous owner in task history', async () => {
  const task = {
    _id: 'task-1',
    title: 'Reassign me',
    status: 'To Do',
    assignee: 'manager-1',
    createdBy: 'admin-1',
    assignments: [],
    activity: [],
    notes: [],
    save: async () => {},
    populate: async () => {},
  };
  Task.findOne = async () => task;
  User.findOne = async () => ({ _id: 'manager-2', role: 'manager', status: 'active' });
  User.find = () => ({ select() { return this; }, limit() { return Promise.resolve([]); } });

  const response = res();
  await updateTask(
    { user: { _id: 'admin-1', role: 'admin' }, params: { id: 'task-1' }, body: { assignee: 'manager-2', assignmentReason: 'Workload balancing' } },
    response,
  );

  assert.equal(response.statusCode, 200);
  assert.equal(task.assignee, 'manager-2');
  assert.deepEqual(task.assignments[0], {
    action: 'reassigned',
    assignee: 'manager-2',
    actor: 'admin-1',
    previousAssignee: 'manager-1',
    reason: 'Workload balancing',
  });
  assert.equal(task.activity[0].type, 'reassigned');
  assert.equal(task.activity[0].details, 'Task reassigned');
});

test('manager can forward a task assigned to them to a direct team lead', async () => {
  const teamLead = { _id: 'lead-1', name: 'Team Lead', role: 'team-lead' };
  const task = {
    _id: 'task-1',
    title: 'Forward this task',
    status: 'To Do',
    assignee: 'manager-1',
    createdBy: 'director-1',
    accountableOwner: 'director-1',
    assignments: [],
    activity: [],
    notes: [],
    save: async () => {},
    populate: async () => {},
  };
  Task.findOne = async () => task;
  User.find = (filter) => {
    if (filter._id) return { select() { return this; }, limit() { return Promise.resolve([]); } };
    return {
      select() {
        return this;
      },
      limit() {
        const parentId = filter.$or[0].reportingTo;
        return Promise.resolve(parentId === 'manager-1' ? [teamLead] : []);
      },
    };
  };

  const response = res();
  await updateTask(
    { user: { _id: 'manager-1', role: 'manager' }, params: { id: 'task-1' }, body: { assignee: 'lead-1' } },
    response,
  );

  assert.equal(response.statusCode, 200);
  assert.equal(task.assignee, 'lead-1');
  assert.equal(task.assignments[0].previousAssignee, 'manager-1');
});

test('director cannot update a visible task without being a participant', async () => {
  User.find = () => ({ select() { return this; }, limit() { return Promise.resolve([]); } });
  Task.findOne = async () => ({
    _id: 'task-1',
    title: 'Another manager task',
    status: 'To Do',
    assignee: 'manager-1',
    createdBy: 'manager-1',
    accountableOwner: 'manager-1',
    collaborators: [],
  });

  const response = res();
  await updateTask(
    { user: { _id: 'director-1', role: 'director' }, params: { id: 'task-1' }, body: { title: 'Changed title' } },
    response,
  );

  assert.equal(response.statusCode, 403);
  assert.equal(response.body.error.message, 'Only task participants can update this task');
});

test('task owner can update a delegated task and add notes', async () => {
  User.find = () => ({ select() { return this; }, limit() { return Promise.resolve([]); } });
  const task = {
    _id: 'task-1',
    status: 'To Do',
    assignee: 'manager-1',
    createdBy: 'director-1',
    accountableOwner: 'director-1',
    collaborators: [],
    notes: [],
    save: async () => {},
    populate: async () => {},
  };
  Task.findOne = async () => task;

  const updateResponse = res();
  await updateTask(
    { user: { _id: 'director-1', role: 'director' }, params: { id: 'task-1' }, body: { title: 'Updated manager task' } },
    updateResponse,
  );
  assert.equal(updateResponse.statusCode, 200);
  assert.equal(task.title, 'Updated manager task');

  const noteResponse = res();
  await addTaskNote(
    { user: { _id: 'director-1', role: 'director' }, params: { id: 'task-1' }, body: { title: 'Owner note', description: 'Waiting for the assigned manager.' } },
    noteResponse,
  );
  assert.equal(noteResponse.statusCode, 201);
  assert.equal(task.notes[0].createdBy, 'director-1');
});

test('delegation creates a linked child without changing parent accountability', async () => {
  const originalTransaction = mongoose.connection.transaction;
  const session = {};
  mongoose.connection.transaction = async (callback) => callback(session);
  const parentId = new mongoose.Types.ObjectId();
  const managerId = new mongoose.Types.ObjectId();
  const leadId = new mongoose.Types.ObjectId();
  const parent = {
    _id: parentId,
    ticketNumber: 'T-100001',
    title: 'Parent task',
    status: 'To Do',
    assignee: managerId,
    accountableOwner: managerId,
    assignments: [],
    activity: [],
    save: async (options) => { assert.equal(options.session, session); },
  };
  User.find = () => ({
    select() {
      return this;
    },
    limit() {
      return Promise.resolve([{ _id: leadId, role: 'team-lead' }]);
    },
  });
  Task.findOne = async () => parent;
  User.findOne = async () => ({ _id: leadId, role: 'team-lead', status: 'active' });
  const originalSave = Task.prototype.save;
  const originalPopulate = Task.prototype.populate;
  let child;
  Task.prototype.save = async function save(options) {
    assert.equal(options.session, session);
    child = this;
  };
  Task.prototype.populate = async () => {};

  try {
    const response = res();
    await delegateTask(
      {
        user: { _id: managerId, role: 'manager' },
        params: { id: String(parentId) },
        body: { title: 'Prepare draft', assignee: String(leadId), assignmentReason: 'Split delivery' },
      },
      response,
    );

    assert.equal(response.statusCode, 201);
    assert.equal(String(child.parentTask), String(parentId));
    assert.equal(String(child.assignee), String(leadId));
    assert.equal(String(child.accountableOwner), String(managerId));
    assert.equal(child.assignments[0].action, 'delegated');
    assert.equal(child.activity[1].details, 'Delegated task created');
    assert.equal(String(parent.assignee), String(managerId));
    assert.equal(String(parent.accountableOwner), String(managerId));
    assert.equal(parent.activity[0].type, 'delegated');
    assert.equal(parent.activity[0].details, 'Delegated work to Unknown user (Team Lead)');
  } finally {
    mongoose.connection.transaction = originalTransaction;
    Task.prototype.save = originalSave;
    Task.prototype.populate = originalPopulate;
  }
});

test('delegation retries with the same key return the original child', async () => {
  const parentId = new mongoose.Types.ObjectId();
  const body = { title: 'Child', assignee: String(new mongoose.Types.ObjectId()) };
  const hash = createHash('sha256').update(JSON.stringify([String(parentId), body])).digest('hex');
  const previous = { _id: 'child-1', creationRequestHash: hash, populate: async () => {} };
  Task.findOne = () => ({ setOptions() { return this; }, select: async () => previous });
  const request = { user: { _id: 'owner', role: 'manager' }, params: { id: String(parentId) }, body, get: () => 'retry-key-123456789' };
  const response = res();
  await delegateTask(request, response);
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.data._id, 'child-1');
  const changed = res();
  await delegateTask({ ...request, body: { ...body, title: 'Changed' } }, changed);
  assert.equal(changed.statusCode, 409);
});

test('assignee can change progress, while a read-only viewer cannot', async () => {
  const task = { _id: 'task-1', title: 'Task', status: 'To Do', assignee: 'sales-1', createdBy: 'manager-1', accountableOwner: 'manager-1', accessUsers: ['viewer-1'], activity: [], notificationOutbox: [], save: async () => {}, populate: async () => {} };
  Task.findOne = async () => task;
  User.find = () => ({ select() { return this; }, limit: async () => [] });
  const viewer = res();
  await updateTask({ user: { _id: 'viewer-1', role: 'sales' }, params: { id: 'task-1' }, body: { status: 'In Progress' } }, viewer);
  assert.equal(viewer.statusCode, 403);
  const assignee = res();
  await updateTask({ user: { _id: 'sales-1', role: 'sales' }, params: { id: 'task-1' }, body: { status: 'In Progress' } }, assignee);
  assert.equal(assignee.statusCode, 200);
  assert.equal(task.status, 'In Progress');
});

test('assigned user cannot mark a task done without review approval', async () => {
  let query;
  Task.find = (filter) => {
    query = filter;
    return {
      populate() {
        return this;
      },
      sort() {
        return this;
      },
      limit() {
        return Promise.resolve([]);
      },
    };
  };
  User.find = () => ({ select() { return this; }, limit() { return Promise.resolve([]); } });

  await listTasks({ user: { _id: 'sales-1', role: 'sales' }, query: {} }, res());
  assert.deepEqual(query, {
    $or: [{ assignee: { $in: ['sales-1'] } }, { createdBy: { $in: ['sales-1'] } }, { accountableOwner: 'sales-1' }, { collaborators: 'sales-1' }, { accessUsers: 'sales-1' }],
  });

  const task = { _id: 'task-1', status: 'To Do', assignee: 'sales-1', save: async () => {}, populate: async () => {} };
  Task.findOne = async (filter) => {
    query = filter;
    return task;
  };
  User.find = () => ({ select() { return this; }, limit() { return Promise.resolve([]); } });

  const response = res();
  await updateTask({ user: { _id: 'sales-1', role: 'sales' }, params: { id: 'task-1' }, body: { status: 'Done' } }, response);

  assert.deepEqual(query, {
    _id: 'task-1',
    $or: [{ assignee: { $in: ['sales-1'] } }, { createdBy: { $in: ['sales-1'] } }, { accountableOwner: 'sales-1' }, { collaborators: 'sales-1' }, { accessUsers: 'sales-1' }],
  });
  assert.equal(response.statusCode, 409);
  assert.equal(task.status, 'To Do');
});

test('assigned user submits review evidence with downloadable attachments', async () => {
  const attachment = { key: 'uploads/document/evidence.pdf', checksum: 'review123', originalName: 'evidence.pdf' };
  attachment.attachmentToken = createAttachmentToken(attachment);
  const task = {
    _id: 'task-1',
    ticketNumber: 'T-100001',
    title: 'Review task',
    status: 'In Progress',
    assignee: 'sales-1',
    accountableOwner: 'manager-1',
    createdBy: 'manager-1',
    activity: [],
    reviewSubmissions: [],
    save: async () => {},
    populate: async () => {},
  };
  Task.findOne = async () => task;
  User.find = () => ({ select() { return this; }, limit() { return Promise.resolve([]); } });

  const bareReviewResponse = res();
  await updateTask(
    { user: { _id: 'sales-1', role: 'sales' }, params: { id: 'task-1' }, body: { status: 'Review' } },
    bareReviewResponse,
  );
  assert.equal(bareReviewResponse.statusCode, 400);

  const response = res();
  await submitTaskForReview(
    { user: { _id: 'sales-1', role: 'sales' }, params: { id: 'task-1' }, body: { description: 'Completed the requested work and attached evidence.', attachments: [attachment] } },
    response,
  );

  assert.equal(response.statusCode, 200);
  assert.equal(task.status, 'Review');
  assert.equal(task.reviewSubmissions[0].description, 'Completed the requested work and attached evidence.');
  assert.equal(task.reviewSubmissions[0].submittedBy, 'sales-1');
  assert.equal(response.body.data.reviewSubmissions[0].attachments[0].originalName, 'evidence.pdf');
  assert.ok(response.body.data.reviewSubmissions[0].attachments[0].attachmentToken);
});

test('only the accountable task owner can approve submitted work', async () => {
  const task = {
    _id: 'task-1',
    status: 'In Progress',
    assignee: 'sales-1',
    accountableOwner: 'manager-1',
    activity: [],
    reviewSubmissions: [],
    save: async () => {},
    populate: async () => {},
  };
  Task.findOne = async () => task;
  User.find = () => ({
    select() { return this; },
    limit() { return Promise.resolve([]); },
  });

  const submitted = res();
  await submitTaskForReview(
    { user: { _id: 'sales-1', role: 'sales' }, params: { id: 'task-1' }, body: { description: 'Ready for manager review.' } },
    submitted,
  );
  assert.equal(submitted.statusCode, 200);
  assert.equal(task.status, 'Review');
  assert.equal(task.submittedForReviewBy, 'sales-1');
  assert.equal(task.activity.at(-1).type, 'submitted-for-review');

  const selfApproval = res();
  await updateTask(
    { user: { _id: 'sales-1', role: 'sales' }, params: { id: 'task-1' }, body: { status: 'Done' } },
    selfApproval,
  );
  assert.equal(selfApproval.statusCode, 403);
  assert.equal(task.status, 'Review');

  const otherManagerApproval = res();
  await updateTask(
    { user: { _id: 'manager-2', role: 'manager' }, params: { id: 'task-1' }, body: { status: 'Done' } },
    otherManagerApproval,
  );
  assert.equal(otherManagerApproval.statusCode, 403);
  assert.equal(task.status, 'Review');

  const approved = res();
  await updateTask(
    { user: { _id: 'manager-1', role: 'manager' }, params: { id: 'task-1' }, body: { status: 'Done', approvalComment: 'Work verified and approved.' } },
    approved,
  );
  assert.equal(approved.statusCode, 200);
  assert.equal(task.status, 'Done');
  assert.equal(task.approvedBy, 'manager-1');
  assert.equal(task.completedBy, 'manager-1');
  assert.equal(task.reviewSubmissions[0].decision, 'approved');
  assert.equal(task.reviewSubmissions[0].decisionComment, 'Work verified and approved.');
  assert.equal(task.activity.at(-1).type, 'approved');
});

test('declined work returns to progress, can be resubmitted, and completes on approval', async () => {
  const task = { _id: 'task-1', status: 'In Progress', assignee: 'sales-1', accountableOwner: 'manager-1', activity: [], reviewSubmissions: [], reviewRejections: [], save: async () => {}, populate: async () => {} };
  Task.findOne = async () => task;
  User.find = () => ({ select() { return this; }, limit: async () => [] });
  const assignee = { _id: 'sales-1', role: 'sales' };
  const owner = { _id: 'manager-1', role: 'manager' };
  const submit = async (description) => {
    const response = res();
    await submitTaskForReview({ user: assignee, params: { id: 'task-1' }, body: { description } }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(task.status, 'Review');
  };
  await submit('First submission');
  const declined = res();
  await rejectTask({ user: owner, params: { id: 'task-1' }, body: { comment: 'Please revise' } }, declined);
  assert.equal(declined.statusCode, 200);
  assert.equal(task.status, 'In Progress');
  await submit('Revised submission');
  const approved = res();
  await updateTask({ user: owner, params: { id: 'task-1' }, body: { status: 'Done' } }, approved);
  assert.equal(approved.statusCode, 200);
  assert.equal(task.status, 'Done');
  assert.deepEqual(task.reviewSubmissions.map((submission) => submission.decision), ['declined', 'approved']);
});

test('review decisions require a current pending submission and legacy tasks can be submitted by their assignee', async () => {
  const task = {
    _id: 'task-1', status: 'Review', assignee: 'sales-1', accountableOwner: 'manager-1',
    activity: [], reviewRejections: [], reviewSubmissions: [], save: async () => {}, populate: async () => {},
  };
  Task.findOne = async () => task;
  User.find = () => ({ select() { return this; }, limit: async () => [] });

  for (const submissions of [[], [{ description: 'Old work', submittedBy: 'sales-1', decision: 'approved' }]]) {
    task.reviewSubmissions = submissions;
    const approval = res();
    await updateTask({ user: { _id: 'manager-1', role: 'manager' }, params: { id: 'task-1' }, body: { status: 'Done' } }, approval);
    assert.equal(approval.statusCode, 409);
    const rejection = res();
    await rejectTask({ user: { _id: 'manager-1', role: 'manager' }, params: { id: 'task-1' }, body: { comment: 'Needs work' } }, rejection);
    assert.equal(rejection.statusCode, 409);
    assert.equal(task.status, 'Review');
    assert.equal(task.reviewSubmissions.length, submissions.length);
  }

  const statusChange = res();
  await updateTask({ user: { _id: 'manager-1', role: 'manager' }, params: { id: 'task-1' }, body: { status: 'In Progress' } }, statusChange);
  assert.equal(statusChange.statusCode, 409);
  const otherUser = res();
  await submitTaskForReview({ user: { _id: 'manager-1', role: 'manager' }, params: { id: 'task-1' }, body: { description: 'Work complete' } }, otherUser);
  assert.equal(otherUser.statusCode, 403);
  const submitted = res();
  await submitTaskForReview({ user: { _id: 'sales-1', role: 'sales' }, params: { id: 'task-1' }, body: { description: 'Completed the work' } }, submitted);
  assert.equal(submitted.statusCode, 200);
  assert.equal(task.reviewSubmissions.at(-1).submittedBy, 'sales-1');
  const duplicate = res();
  await submitTaskForReview({ user: { _id: 'sales-1', role: 'sales' }, params: { id: 'task-1' }, body: { description: 'Duplicate' } }, duplicate);
  assert.equal(duplicate.statusCode, 409);
  const approved = res();
  await updateTask({ user: { _id: 'manager-1', role: 'manager' }, params: { id: 'task-1' }, body: { status: 'Done' } }, approved);
  assert.equal(approved.statusCode, 200);
  assert.equal(task.reviewSubmissions.at(-1).decision, 'approved');
});

test('only the creator can approve or decline project tasks', async () => {
  const task = { _id: 'task-1', project: 'project-1', createdBy: 'creator-1', status: 'Review', assignee: 'sales-1', accountableOwner: 'manager-1', activity: [], reviewSubmissions: [{ description: 'Completed work', submittedBy: 'sales-1', decision: 'pending' }], save: async () => {}, populate: async () => {} };
  Task.findOne = async () => task;
  User.find = () => ({ select() { return this; }, limit: async () => [] });

  const oldOwner = res();
  await updateTask({ user: { _id: 'manager-1', role: 'manager' }, params: { id: 'task-1' }, body: { status: 'Done' } }, oldOwner);
  assert.equal(oldOwner.statusCode, 403);
  const rejected = res();
  await rejectTask({ user: { _id: 'manager-1', role: 'manager' }, params: { id: 'task-1' }, body: { comment: 'Review again' } }, rejected);
  assert.equal(rejected.statusCode, 403);
  const projectOwner = res();
  await updateTask({ user: { _id: 'director-1', role: 'director' }, params: { id: 'task-1' }, body: { status: 'Done' } }, projectOwner);
  assert.equal(projectOwner.statusCode, 403);
  const approved = res();
  await updateTask({ user: { _id: 'creator-1', role: 'sales' }, params: { id: 'task-1' }, body: { status: 'Done', approvalComment: 'Approved' } }, approved);
  assert.equal(approved.statusCode, 200);
  assert.equal(task.status, 'Done');
  assert.equal(task.approvedBy, 'creator-1');
});

test('project task creator cannot approve their own submission, even after reassignment', async () => {
  const task = { _id: 'task-1', project: 'project-1', createdBy: 'creator-1', status: 'Review', assignee: 'creator-1', accountableOwner: 'creator-1', reviewSubmissions: [{ submittedBy: 'creator-1', decision: 'pending' }] };
  Task.findOne = async () => task;
  User.find = () => ({ select() { return this; }, limit: async () => [] });
  for (const assignee of ['creator-1', 'other-1']) {
    task.assignee = assignee;
    const response = res();
    await updateTask({ user: { _id: 'creator-1', role: 'manager' }, params: { id: 'task-1' }, body: { status: 'Done' } }, response);
    assert.equal(response.statusCode, 403);
  }
});

test('a legacy self-assigned project task must be reassigned before submission', async () => {
  Task.findOne = async () => ({ _id: 'task-1', project: 'project-1', createdBy: 'creator-1', assignee: 'creator-1', status: 'To Do' });
  User.find = () => ({ select() { return this; }, limit: async () => [] });
  const response = res();
  await submitTaskForReview({ user: { _id: 'creator-1', role: 'sales' }, params: { id: 'task-1' }, body: { description: 'Finished' } }, response);
  assert.equal(response.statusCode, 409);
  assert.match(response.body.error.message, /Reassign/);
});

test('a creator can decline their old submission after it has been reassigned', async () => {
  const task = { _id: 'task-1', project: 'project-1', createdBy: 'creator-1', status: 'Review', assignee: 'other-1', accountableOwner: 'creator-1', activity: [], reviewRejections: [], reviewSubmissions: [{ submittedBy: 'creator-1', decision: 'pending' }], save: async () => {}, populate: async () => {} };
  Task.findOne = async () => task;
  User.find = () => ({ select() { return this; }, limit: async () => [] });
  const response = res();
  await rejectTask({ user: { _id: 'creator-1', role: 'sales' }, params: { id: 'task-1' }, body: { comment: 'Please submit your work' } }, response);
  assert.equal(response.statusCode, 200);
  assert.equal(task.reviewSubmissions[0].decision, 'declined');
});

test('task collaborators cannot reassign another person\'s task', async () => {
  Task.findOne = async () => ({ _id: 'task-1', createdBy: 'creator-1', accountableOwner: 'owner-1', assignee: 'assignee-1', collaborators: ['collaborator-1'], status: 'To Do' });
  User.find = () => ({ select() { return this; }, limit: async () => [] });
  const response = res();
  await updateTask({ user: { _id: 'collaborator-1', role: 'manager' }, params: { id: 'task-1' }, body: { assignee: 'other-1' } }, response);
  assert.equal(response.statusCode, 403);
});

test('a delegated project task cannot be detached or moved to change its reviewer', async () => {
  const task = { _id: 'task-1', project: 'project-1', createdBy: 'creator-1', status: 'Review', assignee: 'sales-1', accountableOwner: 'manager-1', activity: [], reviewSubmissions: [{ description: 'Completed work', submittedBy: 'sales-1', decision: 'pending' }], save: async () => {}, populate: async () => {} };
  Task.findOne = async () => task;
  User.find = () => ({ select() { return this; }, limit: async () => [] });

  for (const project of ['', null, 'other-project']) {
    const response = res();
    await updateTask({ user: { _id: 'manager-1', role: 'manager' }, params: { id: 'task-1' }, body: { project } }, response);
    assert.equal(response.statusCode, 403);
    assert.equal(task.project, 'project-1');
  }

  const ownerApproval = res();
  await updateTask({ user: { _id: 'manager-1', role: 'manager' }, params: { id: 'task-1' }, body: { status: 'Done' } }, ownerApproval);
  assert.equal(ownerApproval.statusCode, 403);
  const creatorApproval = res();
  await updateTask({ user: { _id: 'creator-1', role: 'sales' }, params: { id: 'task-1' }, body: { status: 'Done' } }, creatorApproval);
  assert.equal(creatorApproval.statusCode, 200);
  assert.equal(task.approvedBy, 'creator-1');
});

test('a non-project task cannot be moved into a project after creation', async () => {
  const task = { _id: 'task-1', createdBy: 'manager-1', accountableOwner: 'manager-1', assignee: 'sales-1', status: 'To Do' };
  Task.findOne = async () => task;
  User.find = () => ({ select() { return this; }, limit: async () => [] });

  const response = res();
  await updateTask({ user: { _id: 'manager-1', role: 'manager' }, params: { id: 'task-1' }, body: { project: 'project-1' } }, response);
  assert.equal(response.statusCode, 403);
  assert.equal(task.project, undefined);
});

test('delegated tasks cannot override the parent project', async () => {
  User.find = () => ({ select() { return this; }, limit: async () => [] });
  for (const [parentProject, requestedProject] of [['project-1', ''], ['project-1', 'project-2'], [undefined, 'project-1']]) {
    const parent = { _id: 'parent-1', project: parentProject, assignee: 'manager-1', status: 'To Do' };
    Task.findOne = async () => parent;
    const response = res();
    await delegateTask({ user: { _id: 'manager-1', role: 'manager' }, params: { id: 'parent-1' }, body: { title: 'Child', project: requestedProject } }, response);
    assert.equal(response.statusCode, 403);
    assert.equal(response.body.error.message, 'Delegated tasks must use the same project as their parent');
  }
});

test('delegated project tasks inherit the project and keep their creator as reviewer', async () => {
  const originalTransaction = mongoose.connection.transaction;
  mongoose.connection.transaction = async (callback) => callback({});
  const projectId = new mongoose.Types.ObjectId();
  const creatorId = new mongoose.Types.ObjectId();
  const ownerId = new mongoose.Types.ObjectId();
  const assigneeId = new mongoose.Types.ObjectId();
  const parent = { _id: new mongoose.Types.ObjectId(), project: projectId, assignee: creatorId, accountableOwner: ownerId, status: 'To Do', activity: [], save: async () => {} };
  Task.findOne = async () => parent;
  Project.findOne = async () => ({ _id: projectId, owner: ownerId, members: [creatorId, assigneeId] });
  User.find = (filter) => ({ select() { return this; }, limit: async () => filter._id ? [{ _id: assigneeId }] : [] });
  const originalSave = Task.prototype.save;
  const originalPopulate = Task.prototype.populate;
  let child;
  Task.prototype.save = async function save() { child = this; };
  Task.prototype.populate = async () => {};

  try {
    const response = res();
    await delegateTask({ user: { _id: creatorId, role: 'manager' }, params: { id: String(parent._id) }, body: { title: 'Child', assignee: String(assigneeId) } }, response);
    assert.equal(response.statusCode, 201);
    assert.equal(String(child.project), String(projectId));
    assert.equal(String(child.createdBy), String(creatorId));
    assert.equal(String(child.accountableOwner), String(ownerId));
  } finally {
    mongoose.connection.transaction = originalTransaction;
    Task.prototype.save = originalSave;
    Task.prototype.populate = originalPopulate;
  }
});

test('task creators can access submitted project tasks through their task scope', async () => {
  const task = { _id: 'task-1', project: 'project-1', createdBy: 'creator-1', status: 'Review', populate: async () => {} };
  User.find = () => ({ select() { return this; }, limit: async () => [] });
  Task.findOne = async (filter) => {
    assert.ok(filter.$or.some((scope) => scope.createdBy?.$in.includes('creator-1')));
    return task;
  };
  const result = res();
  await getTask({ user: { _id: 'creator-1', role: 'sales' }, params: { id: 'task-1' } }, result);
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.data._id, 'task-1');
});

test('task notification recipients include the project owner', async () => {
  User.find = () => ({ select() { return this; }, limit: async () => [] });
  const recipients = await taskNoteRecipientIds({ assignee: 'assignee-1', project: { owner: 'project-owner-1' } }, 'assignee-1');
  assert.ok(recipients.includes('project-owner-1'));
  assert.ok(!recipients.includes('assignee-1'));
});

test('deadline and priority cannot be changed after task creation', async () => {
  const dueDate = new Date('2026-11-20T14:00:00.000Z');
  const task = {
    _id: 'task-1', status: 'To Do', priority: 'Medium', dueDate, assignee: 'sales-1', save: async () => {}, populate: async () => {},
  };
  Task.findOne = async () => task;

  const response = res();
  await updateTask(
    { user: { _id: 'admin-1', role: 'admin' }, params: { id: 'task-1' }, body: { priority: 'High', dueDate: '2026-11-21T14:00:00.000Z' } },
    response,
  );

  assert.equal(response.statusCode, 403);
  assert.equal(response.body.error.message, 'Deadline and priority cannot be changed after task creation');
  assert.equal(task.priority, 'Medium');
  assert.equal(task.dueDate, dueDate);
});

test('the accountable task owner can decline work only with a comment and no attachments', async () => {
  const task = {
    _id: 'task-1', status: 'Review', assignee: 'sales-1', accountableOwner: 'manager-1', activity: [], reviewRejections: [], reviewSubmissions: [{ description: 'Completed work', submittedBy: 'sales-1', decision: 'pending' }], save: async () => {}, populate: async () => {},
  };
  Task.findOne = async () => task;
  User.find = () => ({ select() { return this; }, limit() { return Promise.resolve([]); } });
  AuditLog.create = async () => ({});

  const missingComment = res();
  await rejectTask({ user: { _id: 'manager-1', role: 'manager' }, params: { id: 'task-1' }, body: {} }, missingComment);
  assert.equal(missingComment.statusCode, 400);

  const response = res();
  await rejectTask({ user: { _id: 'manager-1', role: 'manager' }, params: { id: 'task-1' }, body: { comment: 'Please attach the test evidence.', attachments: [{ key: 'not-allowed.pdf' }] } }, response);
  assert.equal(response.statusCode, 200);
  assert.equal(task.status, 'In Progress');
  assert.equal(task.reviewRejections[0].comment, 'Please attach the test evidence.');
  assert.equal(task.reviewRejections[0].attachments, undefined);
  assert.equal(task.reviewSubmissions[0].decision, 'declined');
  assert.equal(task.reviewSubmissions[0].description, 'Completed work');
  assert.equal(task.reviewSubmissions[0].decisionComment, 'Please attach the test evidence.');
  assert.equal(task.activity.at(-1).type, 'rejected');
});

test('legacy decline messages appear below their matching submission', async () => {
  const task = {
    _id: 'task-1',
    status: 'In Progress',
    assignee: 'sales-1',
    accountableOwner: 'manager-1',
    reviewSubmissions: [{
      _id: 'submission-1',
      description: 'Completed the first attempt.',
      attachments: [],
      submittedBy: 'sales-1',
      submittedAt: new Date('2026-11-21T01:00:00.000Z'),
      decision: 'pending',
    }],
    reviewRejections: [{
      comment: 'Please include the test evidence.',
      rejectedBy: { _id: 'manager-1', name: 'Kavita Patel' },
      rejectedAt: new Date('2026-11-21T01:05:00.000Z'),
    }],
    populate: async () => {},
  };
  Task.findOne = async () => task;

  const response = res();
  await getTask({ user: { _id: 'admin-1', role: 'admin' }, params: { id: 'task-1' } }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.data.reviewSubmissions[0].decision, 'declined');
  assert.equal(response.body.data.reviewSubmissions[0].decisionComment, 'Please include the test evidence.');
  assert.equal(response.body.data.reviewSubmissions[0].decidedBy.name, 'Kavita Patel');
});

test('manager sees every configured descendant', async () => {
  const queries = [];
  let taskQuery;
  User.find = (filter) => {
    queries.push(filter);
    const parentId = filter.$or[0].reportingTo;
    const users = parentId === 'manager-1'
      ? [{ _id: 'lead-1' }, { _id: 'lead-2' }]
      : parentId === 'lead-1'
        ? [{ _id: 'member-1' }]
        : parentId === 'lead-2'
          ? [{ _id: 'member-2' }]
          : [];
    return {
      select() {
        return this;
      },
      limit() {
        return Promise.resolve(users);
      },
    };
  };
  Task.find = (filter) => {
    taskQuery = filter;
    return {
      populate() {
        return this;
      },
      sort() {
        return this;
      },
      limit() {
        return Promise.resolve([]);
      },
    };
  };

  await listTasks({ user: { _id: 'manager-1', role: 'manager' }, query: {} }, res());

  assert.deepEqual(queries, [
    directReportQuery('manager-1'), directReportQuery('lead-1'), directReportQuery('lead-2'), directReportQuery('member-1'), directReportQuery('member-2'),
  ]);
  assert.deepEqual(taskQuery, {
    $or: [
      { assignee: { $in: ['manager-1', 'lead-1', 'lead-2', 'member-1', 'member-2'] } },
      { createdBy: { $in: ['manager-1', 'lead-1', 'lead-2', 'member-1', 'member-2'] } },
      { accountableOwner: 'manager-1' },
      { collaborators: 'manager-1' },
      { accessUsers: 'manager-1' },
      { assignments: { $elemMatch: { assignee: 'manager-1' } } },
      { assignments: { $elemMatch: { previousAssignee: 'manager-1' } } },
    ],
  });
});

test('director sees tasks across every configured descendant', async () => {
  const queries = [];
  let taskQuery;
  User.find = (filter) => {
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
      limit() {
        return Promise.resolve(users);
      },
    };
  };
  Task.find = (filter) => {
    taskQuery = filter;
    return {
      populate() {
        return this;
      },
      sort() {
        return this;
      },
      limit() {
        return Promise.resolve([]);
      },
    };
  };

  await listTasks({ user: { _id: 'director-1', role: 'director' }, query: {} }, res());

  assert.deepEqual(queries, [directReportQuery('director-1'), directReportQuery('manager-1'), directReportQuery('lead-1'), directReportQuery('member-1')]);
  assert.deepEqual(taskQuery, {
    $or: [
      { assignee: { $in: ['director-1', 'manager-1', 'lead-1', 'member-1'] } },
      { createdBy: { $in: ['director-1', 'manager-1', 'lead-1', 'member-1'] } },
      { accountableOwner: 'director-1' },
      { collaborators: 'director-1' },
      { accessUsers: 'director-1' },
      { assignments: { $elemMatch: { assignee: 'director-1' } } },
      { assignments: { $elemMatch: { previousAssignee: 'director-1' } } },
    ],
  });
});

test('manager assigned-to-me excludes tasks reassigned outside their current hierarchy', async () => {
  const managerId = 'manager-1';
  const forwardedTask = {
    _id: 'task-forwarded-outside-hierarchy',
    assignee: 'manager-2',
    assignments: [{ previousAssignee: managerId, assignee: 'manager-2' }],
  };
  let taskQuery;
  User.find = () => ({
    select() {
      return this;
    },
    limit() {
      return Promise.resolve([]);
    },
  });
  Task.find = (filter) => {
    taskQuery = filter;
    return {
      populate() {
        return this;
      },
      sort() {
        return this;
      },
      limit() {
        const currentlyAssignedToManager = filter.assignee === managerId;
        return Promise.resolve(currentlyAssignedToManager ? [] : [forwardedTask]);
      },
    };
  };

  const response = res();
  await listTasks({ user: { _id: managerId, role: 'manager' }, query: { assignedTo: 'me', priority: 'Critical' } }, response);

  assert.equal(response.body.data.length, 0);
  assert.equal(taskQuery.assignee, managerId);
  assert.equal(taskQuery.priority, 'Critical');
  assert.ok(taskQuery.$or.some((scope) => scope.assignments?.$elemMatch?.previousAssignee === managerId));
});

test('created-by-me and assigned-to-me filters use the current user', async () => {
  const queries = [];
  User.find = () => ({
    select() {
      return this;
    },
    limit() {
      return Promise.resolve([]);
    },
  });
  Task.find = (filter) => {
    queries.push(filter);
    return {
      populate() {
        return this;
      },
      sort() {
        return this;
      },
      limit() {
        return Promise.resolve([]);
      },
    };
  };

  await listTasks({ user: { _id: 'sales-1', role: 'sales' }, query: { createdBy: 'me' } }, res());
  await listTasks({ user: { _id: 'sales-1', role: 'sales' }, query: { assignedTo: 'me' } }, res());
  await listTasks({ user: { _id: 'manager-1', role: 'manager' }, query: { assignedTo: 'me' } }, res());

  assert.ok(queries[0].createdBy);
  assert.equal(String(queries[0].createdBy), 'sales-1');
  assert.equal(queries[1].assignee, 'sales-1');
  assert.ok(queries[1].$or);
  assert.equal(queries[2].assignee, 'manager-1');
  assert.ok(queries[2].$or);
});

test('deadline filter lists open tasks past their exact deadline', async () => {
  let query;
  Task.find = (filter) => {
    query = filter;
    return {
      populate() {
        return this;
      },
      sort() {
        return this;
      },
      limit() {
        return Promise.resolve([]);
      },
    };
  };

  const before = Date.now();
  await listTasks({ user: { _id: 'admin-1', role: 'admin' }, query: { deadline: 'exceeded' } }, res());
  const after = Date.now();

  assert.deepEqual(query.status, { $ne: 'Done' });
  assert.ok(query.dueDate.$lt instanceof Date);
  assert.ok(query.dueDate.$lt.getTime() >= before && query.dueDate.$lt.getTime() <= after);
});

test('approval queue includes created project tasks and non-project tasks owned by the user', async () => {
  let query;
  Task.find = (filter) => {
    query = filter;
    return {
      populate() { return this; },
      sort() { return this; },
      limit() { return Promise.resolve([]); },
    };
  };

  await listReviewQueue({ user: { _id: 'owner-1', role: 'sales' } }, res());

  assert.deepEqual(query, { status: 'Review', $or: [{ project: { $ne: null }, createdBy: 'owner-1' }, { project: null, accountableOwner: 'owner-1' }] });
});

test('monthly leaderboard ranks on-time completed work ahead of delayed work', async () => {
  let userQuery;
  User.aggregate = async (pipeline) => {
    userQuery = pipeline[0].$match;
    return [{ data: [{ _id: 'user-1', name: 'Asha', role: 'sales', assigned: 2, completed: 2, onTime: 1, delayed: 1 }, { _id: 'user-2', name: 'Bharat', role: 'sales', assigned: 0, completed: 0, onTime: 0, delayed: 0 }], total: [{ count: 2 }] }];
  };

  const response = res();
  await listTaskLeaderboard({ query: { month: '2026-11', level: 'individual' }, user: { _id: 'viewer-1', role: 'admin' } }, response);

  assert.equal(response.statusCode, 200);
  assert.deepEqual(userQuery, { status: 'active', role: { $nin: ['admin', 'superadmin', 'director', 'manager', 'team-lead'] } });
  assert.equal(response.body.meta.month, '2026-11');
  assert.equal(response.body.meta.level, 'individual');
  assert.deepEqual(response.body.data[0], {
    rank: 1,
    user: { _id: 'user-1', name: 'Asha', role: 'sales' },
    assigned: 2,
    completed: 2,
    onTime: 1,
    delayed: 1,
  });
  assert.equal(response.body.data[1].rank, 2);
});

test('monthly leaderboard accepts manager and team lead levels only', async () => {
  const filters = [];
  User.aggregate = async (pipeline) => { filters.push(pipeline[0].$match); return [{ data: [], total: [] }]; };

  await listTaskLeaderboard({ query: { month: '2026-11', level: 'manager' }, user: { _id: 'viewer-1', role: 'admin' } }, res());
  await listTaskLeaderboard({ query: { month: '2026-11', level: 'team-lead' }, user: { _id: 'viewer-1', role: 'admin' } }, res());

  assert.deepEqual(filters, [
    { status: 'active', role: { $in: ['manager'] } },
    { status: 'active', role: { $in: ['team-lead'] } },
  ]);
});

test('leaderboard limits non-admin users to their reporting hierarchy', async () => {
  let leaderboardFilter;
  let taskMatch;
  const viewer = new mongoose.Types.ObjectId();
  User.find = () => ({ select() { return this; }, cursor: async function* () {} });
  User.aggregate = async (pipeline) => { leaderboardFilter = pipeline[0].$match; taskMatch = pipeline[1].$lookup.pipeline[0].$match; return [{ data: [], total: [] }]; };
  await listTaskLeaderboard({ query: { month: '2026-11', level: 'individual' }, user: { _id: viewer, role: 'sales' } }, res());
  assert.deepEqual(leaderboardFilter._id.$in.map(String), [String(viewer)]);
  assert.equal(taskMatch.archivedAt, null);
});

test('superadmin update keeps trusted task attachments', async () => {
  const attachment = {
    key: 'uploads/document/update.pdf',
    checksum: 'update123',
    originalName: 'update.pdf',
    size: 1200,
  };
  attachment.attachmentToken = createAttachmentToken(attachment);
  const task = {
    _id: 'task-1',
    title: 'Task with attachment',
    assignee: 'sales-1',
    createdBy: 'admin-1',
    attachments: [],
    notes: [],
    save: async () => {},
    populate: async () => {},
  };
  let query;
  Task.findOne = async (filter) => {
    query = filter;
    return task;
  };
  User.find = () => ({ select() { return this; }, limit() { return Promise.resolve([]); } });

  const response = res();
  await updateTask(
    {
      user: { _id: 'admin-1', role: 'admin' },
      params: { id: 'task-1' },
      body: { attachments: [attachment] },
    },
    response,
  );

  assert.deepEqual(query, { _id: 'task-1' });
  assert.equal(task.attachments.length, 1);
  assert.equal(task.attachments[0].originalName, 'update.pdf');
  assert.equal(response.body.data.attachments[0].originalName, 'update.pdf');
  assert.ok(response.body.data.attachments[0].attachmentToken);
});

test('completed tasks cannot be edited', async () => {
  const task = { _id: 'task-1', status: 'Done' };
  Task.findOne = async () => task;

  const response = res();
  await updateTask(
    { user: { _id: 'admin-1', role: 'admin' }, params: { id: 'task-1' }, body: { priority: 'High' } },
    response,
  );

  assert.equal(response.statusCode, 409);
  assert.equal(response.body.error.message, 'Completed tasks cannot be edited');
});

test('administrator cannot archive a task', async () => {
  const task = { _id: 'task-1', activity: [], save: async () => {} };
  Task.findOne = async () => task;
  const response = res();

  await deleteTask(
    { user: { _id: 'admin-1', role: 'admin' }, params: { id: 'task-1' }, body: { reason: 'Superseded work' } },
    response,
  );

  assert.equal(response.statusCode, 403);
  assert.equal(task.archivedAt, undefined);
});

test('task owner can archive their own task', async () => {
  const task = { _id: 'task-1', createdBy: 'manager-1', activity: [], save: async () => {} };
  Task.findOne = async () => task;

  const response = res();
  await deleteTask(
    { user: { _id: 'manager-1', role: 'manager' }, params: { id: 'task-1' }, body: {} },
    response,
  );

  assert.equal(response.statusCode, 200);
  assert.equal(task.archivedBy, 'manager-1');
  assert.equal(task.activity.at(-1).details, 'Task archived by owner');
});

test('assigned user can add timestamped task note', async () => {
  const attachment = {
    key: 'uploads/document/note.pdf',
    checksum: 'note123',
    originalName: 'note.pdf',
  };
  attachment.attachmentToken = createAttachmentToken(attachment);
  const task = {
    _id: 'task-1',
    assignee: 'sales-1',
    notes: [],
    save: async () => {},
    populate: async () => {},
  };
  let query;
  Task.findOne = async (filter) => {
    query = filter;
    return task;
  };
  User.find = () => ({ select() { return this; }, limit() { return Promise.resolve([]); } });

  const response = res();
  await addTaskNote(
    {
      user: { _id: 'sales-1', role: 'sales' },
      params: { id: 'task-1' },
      body: {
        title: 'Progress update',
        description: 'API work is ready for review.',
        attachments: [attachment],
      },
    },
    response,
  );

  assert.equal(response.statusCode, 201);
  assert.deepEqual(query, {
    _id: 'task-1',
    $or: [{ assignee: { $in: ['sales-1'] } }, { createdBy: { $in: ['sales-1'] } }, { accountableOwner: 'sales-1' }, { collaborators: 'sales-1' }, { accessUsers: 'sales-1' }],
  });
  assert.equal(task.notes[0].title, 'Progress update');
  assert.equal(task.notes[0].description, 'API work is ready for review.');
  assert.equal(task.notes[0].createdBy, 'sales-1');
  assert.equal(response.body.data.notes[0].attachments.length, 1);
  assert.equal(response.body.data.notes[0].attachments[0].originalName, 'note.pdf');
  assert.ok(response.body.data.notes[0].attachments[0].attachmentToken);
});

test('notes cannot be added while a submitted task awaits approval', async () => {
  const task = { _id: 'task-1', status: 'Review', notes: [] };
  Task.findOne = async () => task;

  const response = res();
  await addTaskNote(
    { user: { _id: 'admin-1', role: 'admin' }, params: { id: 'task-1' }, body: { title: 'Blocked note', description: 'Should not be saved.' } },
    response,
  );

  assert.equal(response.statusCode, 409);
  assert.equal(response.body.error.message, 'Notes are locked while the task is awaiting approval');
  assert.equal(task.notes.length, 0);
});

test('task note recipients include related members and active reporting ancestors, including directors', async () => {
  const users = [
    { _id: 'member-1', reportingTo: ['lead-1'] },
    { _id: 'member-2', reportingTo: ['lead-1'] },
    { _id: 'lead-1', reportingTo: ['manager-1'] },
    { _id: 'manager-1', reportingTo: ['director-1'] },
    { _id: 'director-1', reportingTo: [] },
    { _id: 'viewer-1', manager: 'manager-1' },
  ];
  User.find = (filter) => ({
    select() {
      return this;
    },
    limit() {
      const requestedIds = new Set(filter._id.$in.map(String));
      return Promise.resolve(users.filter((user) => requestedIds.has(String(user._id))));
    },
  });

  const recipients = await taskNoteRecipientIds(
    {
      assignee: 'member-1',
      createdBy: 'member-1',
      accountableOwner: 'member-1',
      collaborators: ['member-2'],
      accessUsers: ['viewer-1'],
    },
    'member-1',
  );

  assert.deepEqual(new Set(recipients), new Set(['member-2', 'viewer-1', 'lead-1', 'manager-1', 'director-1']));
});

test('task status changes notify task participants, collaborators, viewers, and reporting ancestors', async () => {
  let savedEvents;
  const task = {
    _id: 'task-1',
    ticketNumber: 'T-123456',
    title: 'Prepare quarterly report',
    status: 'To Do',
    assignee: 'member-1',
    createdBy: 'creator-1',
    accountableOwner: 'owner-1',
    collaborators: ['collaborator-1'],
    accessUsers: ['viewer-1'],
    attachments: [],
    notes: [],
    activity: [],
    save: async () => { savedEvents = [...task.notificationOutbox]; },
    populate: async () => {},
  };
  const users = [
    { _id: 'member-1', reportingTo: ['lead-1'] },
    { _id: 'creator-1', reportingTo: [] },
    { _id: 'owner-1', reportingTo: [] },
    { _id: 'collaborator-1', reportingTo: ['lead-1'] },
    { _id: 'viewer-1', reportingTo: [] },
    { _id: 'lead-1', reportingTo: ['manager-1'] },
    { _id: 'manager-1', reportingTo: ['director-1'] },
    { _id: 'director-1', reportingTo: [] },
  ];
  Task.findOne = async () => task;
  User.find = (filter) => ({
    select() {
      return this;
    },
    limit() {
      const requestedIds = new Set(filter._id.$in.map(String));
      return Promise.resolve(users.filter((user) => requestedIds.has(String(user._id))));
    },
  });

  const response = res();
  await updateTask(
    { user: { _id: 'admin-1', role: 'admin', name: 'Admin' }, params: { id: task._id }, body: { status: 'In Progress' } },
    response,
  );

  assert.equal(response.statusCode, 200);
  assert.deepEqual(
    new Set(savedEvents[0].recipients.map(String)),
    new Set(['member-1', 'creator-1', 'owner-1', 'collaborator-1', 'viewer-1', 'lead-1', 'manager-1', 'director-1']),
  );
  assert.equal(savedEvents.length, 1);
  assert.equal(savedEvents[0].title, 'Task status changed: T-123456');
  assert.equal(savedEvents[0].body, 'Prepare quarterly report changed from To Do to In Progress');
  assert.equal(savedEvents[0].metadata.type, 'task.status');
  assert.equal(savedEvents[0].metadata.previousStatus, 'To Do');
  assert.equal(savedEvents[0].metadata.status, 'In Progress');
});
