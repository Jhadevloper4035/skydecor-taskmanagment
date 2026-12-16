import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import mongoose from 'mongoose';
import { errorHandler } from '../src/middleware/error.middleware.js';
import { BlockedToken } from '../src/models/blocked-token.model.js';
import { Task } from '../src/models/task.model.js';
import { User } from '../src/models/user.model.js';
import { taskRouter } from '../src/routes/task.routes.js';
import { todoRouter } from '../src/routes/todo.routes.js';
import { projectRouter } from '../src/routes/project.routes.js';
import { meetingRouter } from '../src/routes/meeting.routes.js';
import { roleRouter } from '../src/routes/role.routes.js';
import { createAccessToken } from '../src/services/token.service.js';
import { firstValidationError } from '../src/validators/common.validation.js';
import { createProjectMeetingValidation, createProjectValidation, createTaskValidation, createTodoValidation, meetingMinutesValidation, milestoneValidation, notificationReadValidation, roleCreateValidation, taskNoteValidation, taskSubmissionValidation, updateTaskValidation } from '../src/validators/work.validation.js';

async function validate(chains, data, params = {}) {
  const req = { body: data, params };
  for (const chain of chains) if (chain.run) await chain.run(req);
  return firstValidationError(req);
}

test('work validators accept supported forms and reject malformed values', async () => {
  const id = new mongoose.Types.ObjectId().toString();
  const valid = [
    [createTaskValidation, { title: 'Task', assignee: id, dueDate: '', project: '', collaborators: [], labels: 'one, two', attachments: [] }],
    [updateTaskValidation, { status: 'Done', approvalComment: '' }, { id }],
    [createTodoValidation, { title: 'Personal todo', status: 'Pending', assignedTo: id }],
    [createProjectValidation, { name: 'Project', departments: [id], members: [], viewers: [], attachments: [] }],
    [createProjectValidation, { name: 'Project', department: id }],
    [milestoneValidation, { name: 'Milestone', project: id, dueDate: '2027-01-01' }],
    [createProjectMeetingValidation, { title: 'Meeting', startAt: '2027-01-01T10:00:00.000Z', durationMinutes: 30, meetingType: 'online', location: 'https://meet.google.com/example' }, { id }],
    [meetingMinutesValidation, { text: 'Minutes' }, { id, meetingId: id }],
    [taskSubmissionValidation, { description: 'Ready', attachments: [] }, { id }],
    [taskNoteValidation, { title: 'Note', description: 'Details' }, { id }],
    [roleCreateValidation, { name: 'team member', label: 'Team member' }],
    [notificationReadValidation, { all: true }],
  ];
  for (const [chains, payload, params] of valid) assert.equal(await validate(chains, payload, params), null);

  const invalid = [
    [createTaskValidation, { title: { $ne: null }, assignee: id }],
    [createTaskValidation, { title: 'Task', assignee: id, collaborators: [{ $ne: null }] }],
    [createTodoValidation, { title: 'Todo', status: 'Invalid' }],
    [createProjectValidation, { name: 'Project', departments: [id], attachments: 'invalid' }],
    [createProjectValidation, { name: 'Project', departments: [] }],
    [milestoneValidation, { name: 'Milestone', project: { $ne: null } }],
    [createProjectMeetingValidation, { title: 'Meeting', durationMinutes: {}, meetingType: 'online' }, { id }],
    [meetingMinutesValidation, { text: '   ' }, { id, meetingId: id }],
    [taskNoteValidation, { title: 'Note', description: [] }, { id }],
    [notificationReadValidation, { ids: [{ $ne: null }] }],
  ];
  for (const [chains, payload, params] of invalid) assert.ok(await validate(chains, payload, params));
});

test('write routes validate input after authentication and administrator restrictions', async () => {
  const originals = { findUser: User.findById, blocked: BlockedToken.exists, findTask: Task.findOne };
  const adminId = new mongoose.Types.ObjectId().toString();
  const managerId = new mongoose.Types.ObjectId().toString();
  User.findById = (id) => ({ select: async () => ({ _id: id, role: String(id) === adminId ? 'admin' : 'manager', status: 'active' }) });
  BlockedToken.exists = async () => false;
  Task.findOne = () => { throw new Error('Invalid task reached the database'); };
  const app = express();
  app.use(express.json());
  app.use('/tasks', taskRouter);
  app.use('/todos', todoRouter);
  app.use('/projects', projectRouter);
  app.use('/meetings', meetingRouter);
  app.use('/roles', roleRouter);
  app.use(errorHandler);
  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
    listener.once('error', reject);
  });
  const adminToken = createAccessToken({ id: adminId, role: 'admin' });
  const managerToken = createAccessToken({ id: managerId, role: 'manager' });
  const send = (path, token, data, method = 'POST') => fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(data),
  });
  const id = new mongoose.Types.ObjectId().toString();
  try {
    assert.equal((await send('/tasks', null, { title: {} })).status, 401);
    assert.equal((await send('/tasks', adminToken, { title: {} })).status, 403);
    assert.equal((await send('/tasks', managerToken, { title: {}, assignee: id })).status, 400);
    assert.equal((await send(`/tasks/${id}`, managerToken, { title: { $ne: null } }, 'PATCH')).status, 400);
    assert.equal((await send('/projects/departments', managerToken, { name: {} })).status, 403);
    assert.equal((await send('/projects/departments', adminToken, { name: {}, code: 'AB' })).status, 400);
    assert.equal((await send('/todos', managerToken, { title: [] })).status, 400);
    assert.equal((await send(`/meetings/${id}/notes`, managerToken, { text: { $ne: null } })).status, 400);
    assert.equal((await send('/roles', adminToken, { name: [] })).status, 400);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    User.findById = originals.findUser;
    BlockedToken.exists = originals.blocked;
    Task.findOne = originals.findTask;
  }
});
