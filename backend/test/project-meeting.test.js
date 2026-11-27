import assert from 'node:assert/strict';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { addProjectMeetingMinutes, changeProjectMeetingSchedule, completeProjectMeeting, createProjectMeeting, getProjectMeeting, listUpcomingProjectMeetings } from '../src/controllers/project-meeting.controller.js';
import { Project } from '../src/models/project.model.js';
import { Meeting } from '../src/models/meeting.model.js';
import { User } from '../src/models/user.model.js';
import { AuditLog } from '../src/models/audit-log.model.js';

function response() { return { statusCode: 200, status(value) { this.statusCode = value; return this; }, json(value) { this.body = value; return this; } }; }

test('project meeting invitations validate the link and store email intent for active project members', async () => {
  const owner = new mongoose.Types.ObjectId();
  const member = new mongoose.Types.ObjectId();
  const viewer = new mongoose.Types.ObjectId();
  const project = { _id: new mongoose.Types.ObjectId(), name: 'Project', code: 'P-123456', owner, members: [member], viewers: [viewer] };
  const originals = { project: Project.findOne, user: User.find, save: Meeting.prototype.save, audit: AuditLog.create };
  let saved;
  Project.findOne = async (filter) => { assert.deepEqual(filter.$or, [{ owner }, { members: owner }]); return project; };
  User.find = (filter) => ({ select: async () => filter._id.$in.map((_id) => ({ _id })) });
  Meeting.prototype.save = async function save() { saved = this; };
  AuditLog.create = async () => ({});
  const req = { user: { _id: owner, role: 'manager' }, params: { id: String(project._id) }, body: { title: 'Review', agenda: '', startAt: new Date(Date.now() + 3600000).toISOString(), durationMinutes: 30, location: 'https://meet.google.com/abc-defg-hij' } };
  try {
    const invalid = response();
    await createProjectMeeting({ ...req, body: { ...req.body, location: 'https://meet.google.com.evil.example/abc' } }, invalid);
    assert.equal(invalid.statusCode, 400);
    const result = response();
    await createProjectMeeting(req, result);
    assert.equal(result.statusCode, 201);
    assert.deepEqual(new Set(saved.notificationOutbox[0].recipients.map(String)), new Set([owner, member, viewer].map(String)));
    assert.match(saved.notificationOutbox[0].emailBody, /https:\/\/meet\.google\.com\/abc-defg-hij/);
    assert.doesNotMatch(saved.notificationOutbox[0].body, /meet\.google/);
    assert.equal(String(saved.project), String(project._id));
    const invalidPlace = response();
    await createProjectMeeting({ ...req, body: { ...req.body, meetingType: 'in-person', location: '   ' } }, invalidPlace);
    assert.equal(invalidPlace.statusCode, 400);
    const inPerson = response();
    await createProjectMeeting({ ...req, body: { ...req.body, meetingType: 'in-person', location: '  Dubai office  ' } }, inPerson);
    assert.equal(inPerson.statusCode, 201);
    assert.equal(saved.meetingType, 'in-person');
    assert.equal(saved.location, 'Dubai office');
    assert.match(saved.notificationOutbox[0].emailBody, /Place: Dubai office/);
    assert.doesNotMatch(saved.notificationOutbox[0].emailBody, /Google Meet/);
    const invalidType = response();
    await createProjectMeeting({ ...req, body: { ...req.body, meetingType: 'phone' } }, invalidType);
    assert.equal(invalidType.statusCode, 400);
  } finally { Project.findOne = originals.project; User.find = originals.user; Meeting.prototype.save = originals.save; AuditLog.create = originals.audit; }
});

test('project owner can manage another organizer meeting; other members cannot', async () => {
  const owner = new mongoose.Types.ObjectId();
  const member = new mongoose.Types.ObjectId();
  const projectId = new mongoose.Types.ObjectId();
  const meetingId = new mongoose.Types.ObjectId();
  const original = { project: Project.findOne, users: User.find, update: Meeting.findOneAndUpdate, audit: AuditLog.create };
  const project = { _id: projectId, owner, members: [member], viewers: [], name: 'Project' };
  let operation;
  Project.findOne = async () => project;
  User.find = () => ({ select: async () => [{ _id: owner }, { _id: member }] });
  Meeting.findOneAndUpdate = async (filter, update) => { operation = { filter, update }; return filter.organizer ? null : { _id: meetingId, status: update.$set.status }; };
  AuditLog.create = async () => ({});
  const req = { user: { _id: owner, role: 'manager' }, params: { id: String(projectId), meetingId: String(meetingId), action: 'reschedule' }, body: { startAt: new Date(Date.now() + 7200000).toISOString(), durationMinutes: 60 } };
  try {
    const rescheduled = response();
    await changeProjectMeetingSchedule(req, rescheduled);
    assert.equal(rescheduled.statusCode, 200);
    assert.equal(operation.filter.organizer, undefined);
    assert.equal(operation.update.$set.status, 'RESCHEDULED');
    assert.ok(operation.update.$set.reminderVersion);
    assert.equal(operation.update.$unset.reminderSentAt, 1);
    assert.equal(operation.update.$push.notificationOutbox.metadata.type, 'project.meeting.rescheduled');
    const denied = response();
    await changeProjectMeetingSchedule({ ...req, user: { _id: member, role: 'team-lead' } }, denied);
    assert.equal(denied.statusCode, 409);
    assert.equal(String(operation.filter.organizer), String(member));
    const invalid = response();
    await changeProjectMeetingSchedule({ ...req, body: { startAt: 'bad', durationMinutes: 60 } }, invalid);
    assert.equal(invalid.statusCode, 400);
    const cancelled = response();
    await changeProjectMeetingSchedule({ ...req, params: { ...req.params, action: 'cancel' }, body: {} }, cancelled);
    assert.equal(operation.update.$set.status, 'CANCELLED');
    assert.equal(operation.update.$push.notificationOutbox.metadata.type, 'project.meeting.cancelled');
    const completed = response();
    await completeProjectMeeting(req, completed);
    assert.equal(completed.statusCode, 200);
    assert.equal(operation.filter.organizer, undefined);
  } finally { Project.findOne = original.project; User.find = original.users; Meeting.findOneAndUpdate = original.update; AuditLog.create = original.audit; }
});

test('upcoming project meetings use current project access and paginate', async () => {
  const original = Meeting.aggregate;
  const userId = new mongoose.Types.ObjectId();
  let pipeline;
  Meeting.aggregate = async (value) => { pipeline = value; return [{ items: [], count: [{ total: 21 }] }]; };
  try {
    const res = response();
    await listUpcomingProjectMeetings({ user: { _id: userId, role: 'manager' }, query: { page: '2' } }, res);
    assert.equal(res.body.meta.total, 21);
    assert.equal(pipeline[3].$match.$or[1]['projectInfo.members'].toString(), userId.toString());
    assert.equal(pipeline[5].$facet.items[0].$skip, 20);
    const invalid = response();
    await listUpcomingProjectMeetings({ user: { _id: userId }, query: { page: '0' } }, invalid);
    assert.equal(invalid.statusCode, 400);
  } finally { Meeting.aggregate = original; }
});

test('only admins can list all project meetings across active projects', async () => {
  const original = Meeting.aggregate;
  let pipeline;
  Meeting.aggregate = async (value) => { pipeline = value; return [{ items: [], count: [{ total: 25 }] }]; };
  const user = { _id: new mongoose.Types.ObjectId(), role: 'admin' };
  try {
    const result = response();
    await listUpcomingProjectMeetings({ user, query: { page: '2', scope: 'all' } }, result);
    assert.deepEqual(pipeline[0].$match, { project: { $ne: null } });
    assert.deepEqual(pipeline[3].$match, { 'projectInfo.status': 'active' });
    assert.equal(pipeline[5].$facet.items[0].$skip, 20);
    assert.equal(result.body.meta.total, 25);
    const denied = response();
    await listUpcomingProjectMeetings({ user: { ...user, role: 'manager' }, query: { scope: 'all' } }, denied);
    assert.equal(denied.statusCode, 403);
  } finally { Meeting.aggregate = original; }
});

test('project meeting access checks current membership and minutes require completed meetings', async () => {
  const owner = new mongoose.Types.ObjectId();
  const projectId = new mongoose.Types.ObjectId();
  const meetingId = new mongoose.Types.ObjectId();
  const originals = { project: Project.findOne, meeting: Meeting.findOne, update: Meeting.findOneAndUpdate, users: User.find, audit: AuditLog.create };
  let writable = false;
  Project.findOne = async (filter) => {
    if (filter.$or.some((part) => part.viewers)) return { _id: projectId, owner, members: [], viewers: [] };
    return writable ? { _id: projectId, owner, members: [], viewers: [] } : null;
  };
  Meeting.findOne = () => ({ select() { return this; }, populate: async () => ({ _id: meetingId }) });
  User.find = () => ({ select: async () => [{ _id: owner }] });
  Meeting.findOneAndUpdate = async () => null;
  AuditLog.create = async () => ({});
  const req = { user: { _id: owner, role: 'manager' }, params: { id: String(projectId), meetingId: String(meetingId) }, body: { text: 'Minutes' } };
  try {
    const visible = response();
    await getProjectMeeting(req, visible);
    assert.equal(visible.statusCode, 200);
    const viewer = response();
    await addProjectMeetingMinutes(req, viewer);
    assert.equal(viewer.statusCode, 404);
    writable = true;
    const pending = response();
    await addProjectMeetingMinutes(req, pending);
    assert.equal(pending.statusCode, 409);
    let update;
    Meeting.findOneAndUpdate = async (filter, value) => { assert.equal(filter.status, 'COMPLETED'); update = value; return { _id: meetingId }; };
    const success = response();
    await addProjectMeetingMinutes(req, success);
    assert.equal(success.statusCode, 201);
    assert.equal(update.$push.minutes.text, 'Minutes');
    assert.equal(update.$push.notificationOutbox.metadata.type, 'project.meeting.minutes');
  } finally { Project.findOne = originals.project; Meeting.findOne = originals.meeting; Meeting.findOneAndUpdate = originals.update; User.find = originals.users; AuditLog.create = originals.audit; }
});
