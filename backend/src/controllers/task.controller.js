import { Task, TASK_PRIORITIES, TASK_STATUSES } from '../models/task.model.js';
import { Milestone } from '../models/milestone.model.js';
import { Project } from '../models/project.model.js';
import { User } from '../models/user.model.js';
import { AuditLog } from '../models/audit-log.model.js';
import { allDescendantIds, directReports } from '../services/hierarchy.service.js';
import { recordAudit } from '../services/audit.service.js';
import { addNotificationEvent } from '../models/notification-outbox.js';
import { signAttachmentUrls, trustedAttachment } from '../services/upload.service.js';
import mongoose from 'mongoose';
import { createHash } from 'node:crypto';
import { taskQueryFor } from '../services/task-access.service.js';

const TASK_MANAGEMENT_ADMIN_ROLES = ['admin', 'superadmin'];
const TASK_MONITORING_ROLES = ['admin', 'superadmin'];
const TASK_ASSIGNER_ROLES = [...TASK_MANAGEMENT_ADMIN_ROLES, 'director', 'manager', 'team-lead'];
const LEADERBOARD_LEVELS = {
  manager: { roles: ['manager'] },
  'team-lead': { roles: ['team-lead'] },
  individual: { excludedRoles: ['admin', 'superadmin', 'director', 'manager', 'team-lead'] },
};

function canManageAllTasks(user) {
  return TASK_MANAGEMENT_ADMIN_ROLES.includes(user.role);
}

function canMonitorAllTasks(user) {
  return TASK_MONITORING_ROLES.includes(user.role);
}

function canAssignTasks(user) {
  return TASK_ASSIGNER_ROLES.includes(user.role);
}

function canAssignToRole(user, assigneeRole) {
  if (canManageAllTasks(user)) return assigneeRole !== 'admin';
  if (user.role === 'director') return assigneeRole === 'manager';
  if (user.role === 'manager') return assigneeRole === 'team-lead';
  if (user.role === 'team-lead') return !['admin', 'director', 'manager', 'team-lead'].includes(assigneeRole);
  return false;
}

function canApproveTask(user, task) {
  return userId(user) !== userId(task.assignee) && userId(user) !== userId(latestPendingSubmission(task)?.submittedBy) && userId(user) === userId(task.project ? task.createdBy : task.accountableOwner);
}

function canRejectTask(user, task) {
  return userId(user) !== userId(task.assignee) && userId(user) === userId(task.project ? task.createdBy : task.accountableOwner);
}

async function findReviewableTask(user, taskId) {
  return Task.findOne(await taskQueryFor(user, { _id: taskId }));
}

function canSubmitTaskForReview(user, task) {
  return userId(user) === userId(task.assignee);
}

function monthRange(value) {
  const month = String(value || '').trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return null;
  const [year, monthNumber] = month.split('-').map(Number);
  return {
    month,
    start: new Date(Date.UTC(year, monthNumber - 1, 1)),
    end: new Date(Date.UTC(year, monthNumber, 1)),
  };
}

function cleanLabels(labels) {
  return (Array.isArray(labels) ? labels : String(labels || '').split(','))
    .map((label) => String(label).trim())
    .filter(Boolean)
    .slice(0, 12);
}

function cleanAttachments(attachments) {
  const verified = (Array.isArray(attachments) ? attachments : []).map(trustedAttachment);
  if (verified.some((attachment) => !attachment)) {
    throw Object.assign(new Error('Upload valid attachments before saving.'), { statusCode: 400 });
  }
  return verified.slice(0, 10)
    .map(({ key, contentType, originalName, size, checksum }) => ({ key, contentType, originalName, size, checksum }));
}

function cleanUserIds(value) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) return null;
  return [...new Set(value.map((id) => String(id || '').trim()).filter(Boolean))].slice(0, 20);
}

function userId(user) {
  return String(user?._id || user || '');
}

function userLabel(user) {
  const name = user?.name || 'Unknown user';
  const role = user?.role?.split('-').map((part) => part[0].toUpperCase() + part.slice(1)).join(' ');
  return role ? `${name} (${role})` : name;
}

function addActivity(task, type, actor, details) {
  task.activity ||= [];
  task.activity.push({ type, actor, details });
}

function addAssignment(task, action, assignee, actor, previousAssignee, reason) {
  task.assignments ||= [];
  task.assignments.push({ action, assignee, actor, previousAssignee, reason });
}

function isReadOnlyTaskUser(user, task) {
  const isParticipant = [task.assignee, task.accountableOwner, ...(task.collaborators || [])].some((person) => userId(person) === userId(user));
  return !isParticipant && !canAssignTasks(user) && (task.accessUsers || []).some((person) => userId(person) === userId(user));
}

function canUpdateTask(user, task) {
  if (canManageAllTasks(user)) return true;
  return [task.createdBy, task.accountableOwner, task.assignee, ...(task.collaborators || [])]
    .some((person) => userId(person) === userId(user));
}

function canEditTaskDetails(user, task) {
  return canManageAllTasks(user) || [task.createdBy, task.accountableOwner]
    .some((person) => userId(person) === userId(user));
}

function latestPendingSubmission(task) {
  const submission = task.reviewSubmissions?.at(-1);
  return submission && (!submission.decision || submission.decision === 'pending') ? submission : undefined;
}

function patchTask(task, body, actorId) {
  if (body.title !== undefined) task.title = body.title;
  if (body.description !== undefined) task.description = body.description;
  if (body.acceptanceCriteria !== undefined) task.acceptanceCriteria = body.acceptanceCriteria;
  if (TASK_PRIORITIES.includes(body.priority)) task.priority = body.priority;
  if (TASK_STATUSES.includes(body.status)) {
    task.status = body.status;
    task.completedAt = body.status === 'Done' ? task.completedAt || new Date() : undefined;
    task.completedBy = body.status === 'Done' ? actorId : undefined;
  }
  if (body.dueDate !== undefined) task.dueDate = body.dueDate ? new Date(body.dueDate) : undefined;
  if (body.projectEpic !== undefined) task.projectEpic = body.projectEpic;
  if (body.labels !== undefined) task.labels = cleanLabels(body.labels);
  if (body.dependenciesBlockers !== undefined) task.dependenciesBlockers = body.dependenciesBlockers;
  if (body.technicalNotes !== undefined) task.technicalNotes = body.technicalNotes;
  if (body.attachments !== undefined) task.attachments = cleanAttachments(body.attachments);
  if (body.estimate !== undefined) task.estimate = body.estimate;
  if (body.definitionOfDone !== undefined) task.definitionOfDone = body.definitionOfDone;
}

function populateTask(task) {
  return task.populate([
    {
      path: 'assignee',
      select: 'name email role status manager',
      populate: {
        path: 'manager',
        select: 'name email role status manager',
        populate: { path: 'manager', select: 'name email role status' },
      },
    },
    { path: 'createdBy', select: 'name email role status' },
    { path: 'accountableOwner', select: 'name email role status' },
    { path: 'collaborators', select: 'name email role status' },
    { path: 'accessUsers', select: 'name email role status' },
    { path: 'department', select: 'name code manager' },
    { path: 'project', select: 'name code department owner members' },
    { path: 'milestone', select: 'name dueDate status project' },
    { path: 'completedBy', select: 'name email role status' },
    { path: 'submittedForReviewBy', select: 'name email role status' },
    { path: 'reviewSubmissions.submittedBy', select: 'name email role status' },
    { path: 'reviewSubmissions.decidedBy', select: 'name email role status' },
    { path: 'reviewRejections.rejectedBy', select: 'name email role status' },
    { path: 'approvedBy', select: 'name email role status' },
    { path: 'notes.createdBy', select: 'name email role status' },
    { path: 'assignments.assignee', select: 'name email role status' },
    { path: 'assignments.previousAssignee', select: 'name email role status' },
    { path: 'assignments.actor', select: 'name email role status' },
    { path: 'activity.actor', select: 'name email role status' },
  ]);
}

async function taskData(task) {
  const data = typeof task.toObject === 'function' ? task.toObject() : { ...task };
  if (data.parentTask) {
    data.activity = (data.activity || []).map((entry) => entry.type === 'delegated' && String(entry.details || '').startsWith('Delegated from parent task')
      ? { ...entry, details: 'Delegated task created' }
      : entry);
  }
  delete data.parentTask;
  delete data.notificationOutbox;
  delete data.creationRequestKey;
  delete data.creationRequestHash;
  // Older records predate accountableOwner; their assignee remains accountable.
  data.accountableOwner ||= data.assignee;
  data.attachments = await signAttachmentUrls(data.attachments || []);
  data.notes = await Promise.all(
    (data.notes || []).map(async (note) => ({
      ...note,
      attachments: await signAttachmentUrls(note.attachments || []),
    })),
  );
  data.reviewSubmissions = await Promise.all(
    (data.reviewSubmissions || []).map(async (submission) => ({
      ...submission,
      attachments: await signAttachmentUrls(submission.attachments || []),
    })),
  );

  // Older declines were recorded separately; pair each with its most recent unanswered submission for display.
  for (const rejection of [...(data.reviewRejections || [])].sort((a, b) => new Date(a.rejectedAt) - new Date(b.rejectedAt))) {
    const rejectedAt = new Date(rejection.rejectedAt).getTime();
    if (!Number.isFinite(rejectedAt)) continue;
    const submission = [...data.reviewSubmissions].reverse().find((item) => {
      const submittedAt = new Date(item.submittedAt).getTime();
      return (!item.decision || item.decision === 'pending') && Number.isFinite(submittedAt) && submittedAt <= rejectedAt;
    });
    if (!submission) continue;
    submission.decision = 'declined';
    submission.decisionComment = rejection.comment;
    submission.decidedBy = rejection.rejectedBy;
    submission.decidedAt = rejection.rejectedAt;
  }
  return data;
}

async function findAssignee(user, id) {
  if (canManageAllTasks(user)) return User.findOne({ _id: id, status: 'active', role: { $ne: 'admin' } });
  const reports = await directReports(user._id, 'name email role status manager reportingTo');
  return reports.find((report) => userId(report) === String(id) && canAssignToRole(user, report.role)) || null;
}

async function findCollaborators(user, value, assigneeId) {
  const ids = cleanUserIds(value);
  if (ids === undefined) return undefined;
  if (!ids) return null;

  const collaborators = [];
  for (const id of ids) {
    let collaborator = await findAssignee(user, id);
    if (!collaborator && ['director', 'manager'].includes(user.role) && String(id) !== userId(user) && mongoose.isValidObjectId(id)) {
      collaborator = await User.findOne({ _id: id, status: 'active', role: user.role });
    }
    if (!collaborator) return null;
    if (userId(collaborator) !== userId(assigneeId)) collaborators.push(collaborator._id);
  }
  return collaborators;
}

async function findTaskProject(user, id, includeViewers = false) {
  if (!id || !mongoose.isValidObjectId(id)) return null;
  const project = await Project.findOne({ _id: id, status: 'active' });
  if (!project) return null;
  if (canManageAllTasks(user) || userId(project.owner) === userId(user) || (project.members || []).some((member) => userId(member) === userId(user))) return project;
  if (includeViewers && (project.viewers || []).some((viewer) => userId(viewer) === userId(user))) return project;
  return null;
}

async function projectTaskPeople(project, value, includeViewers = false) {
  const selected = cleanUserIds(value);
  if (selected === undefined) return [];
  if (!selected) return null;
  const allowed = new Set([project.owner, ...(project.members || []), ...(includeViewers ? project.viewers || [] : [])].map(userId));
  if (selected.some((id) => !mongoose.isValidObjectId(id) || !allowed.has(id))) return null;
  if (!selected.length) return [];
  const users = await User.find({ _id: { $in: selected }, status: 'active', role: { $nin: ['admin', 'superadmin'] } }).select('_id').limit(100);
  return users.length === selected.length ? users.map((user) => user._id) : null;
}

async function applyTaskStructure(task, body, user) {
  if (body.project === undefined && body.milestone === undefined) return '';
  if (body.project !== undefined) {
    if (!body.project) {
      if (body.milestone) return 'Select a project before selecting a milestone';
      task.project = undefined;
      task.department = undefined;
      task.milestone = undefined;
      return '';
    }
    const project = await findTaskProject(user, body.project);
    if (!project) return 'Select an active project you can access';
    task.project = project._id;
    task.department = project.department;
    if (body.milestone === undefined) task.milestone = undefined;
  }
  if (body.milestone === undefined) return '';
  if (!body.milestone) {
    task.milestone = undefined;
    return '';
  }
  if (!task.project) return 'Select a project before selecting a milestone';
  if (!mongoose.isValidObjectId(body.milestone)) return 'Select an active milestone for this project';
  const milestone = await Milestone.findOne({ _id: body.milestone, project: task.project, status: { $ne: 'cancelled' } });
  if (!milestone) return 'Select an active milestone for this project';
  task.milestone = milestone._id;
  return '';
}

function notificationMetadata(type, taskId, actor) {
  return {
    type,
    taskId,
    fromName: actor.name || actor.email || 'User',
    fromRole: actor.role,
  };
}

export async function taskNoteRecipientIds(task, actorId) {
  const recipientIds = new Set(
    [
      task.assignee,
      task.createdBy,
      task.accountableOwner,
      ...(task.collaborators || []),
      ...(task.accessUsers || []),
      task.project?.owner,
    ]
      .map(userId)
      .filter(Boolean),
  );
  const visited = new Set();
  let frontier = [...recipientIds];
  const userFields = '_id manager additionalDirectors reportingTo';

  while (frontier.length && visited.size < 1000) {
    const currentIds = frontier.filter((id) => !visited.has(id)).slice(0, 1000 - visited.size);
    currentIds.forEach((id) => visited.add(id));
    if (!currentIds.length) break;

    const users = await User.find({ _id: { $in: currentIds }, status: 'active' })
      .select(userFields)
      .limit(1000);
    const parentIds = [
      ...new Set(
        users.flatMap((user) => {
          const reportingTo = user.reportingTo?.length
            ? user.reportingTo
            : [user.manager, ...(user.additionalDirectors || [])];
          return reportingTo.map(userId).filter(Boolean);
        }),
      ),
    ].filter((id) => !visited.has(id) && !recipientIds.has(id));

    if (!parentIds.length) break;
    const parents = await User.find({ _id: { $in: parentIds }, status: 'active' })
      .select(userFields)
      .limit(1000);
    parents.forEach((parent) => recipientIds.add(userId(parent)));
    frontier = parents.map(userId);
  }

  recipientIds.delete(userId(actorId));
  return [...recipientIds];
}

async function queueTaskStatusChange(task, actor, previousStatus) {
  const recipients = await taskNoteRecipientIds(task, actor._id);
  const submittedForReview = previousStatus === 'Review' && task.status === 'Review';
  addNotificationEvent(task, recipients, {
    title: `${submittedForReview ? 'Task submitted for review' : 'Task status changed'}: ${task.ticketNumber || task._id}`,
    body: submittedForReview ? `${task.title} is ready for review` : `${task.title} changed from ${previousStatus} to ${task.status}`,
    metadata: {
      ...notificationMetadata('task.status', task._id, actor),
      previousStatus,
      status: task.status,
    },
  });
}

export async function listTaskAssignees(req, res) {
  if (!canAssignTasks(req.user)) return res.status(403).json({ error: { message: 'Forbidden' } });
  let users;
  if (canManageAllTasks(req.user)) {
    users = await User.find({ status: 'active', role: { $ne: 'admin' } }).select('name email role status manager reportingTo').sort({ name: 1 }).limit(1000);
  } else {
    const reports = await directReports(req.user._id, 'name email role status manager reportingTo');
    users = reports
      .filter((report) => canAssignToRole(req.user, report.role))
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  }
  return res.json({ data: users });
}

export async function listTaskParticipants(req, res) {
  if (!canAssignTasks(req.user)) return res.status(403).json({ error: { message: 'Forbidden' } });
  if (canManageAllTasks(req.user)) return listTaskAssignees(req, res);
  const reports = (await directReports(req.user._id, 'name email role status manager reportingTo'))
    .filter((report) => canAssignToRole(req.user, report.role));
  const peers = ['director', 'manager'].includes(req.user.role)
    ? await User.find({ status: 'active', role: req.user.role, _id: { $ne: req.user._id } }).select('name email role status').sort({ name: 1 }).limit(1000)
    : [];
  const people = [...new Map([...reports, ...peers].map((person) => [userId(person), person])).values()];
  people.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  return res.json({ data: people });
}

export async function getProjectTaskSummary(req, res) {
  const { projectId } = req.params;
  if (!mongoose.isValidObjectId(projectId)) return res.status(400).json({ error: { message: 'Invalid project ID' } });
  if (!(await findTaskProject(req.user, projectId, true))) return res.status(404).json({ error: { message: 'Project not found' } });
  const filter = await taskQueryFor(req.user, { project: new mongoose.Types.ObjectId(projectId), archivedAt: null });
  const now = new Date();
  const milestoneFilter = { project: new mongoose.Types.ObjectId(projectId), status: { $in: ['planned', 'active', 'review', 'completed'] } };
  const progressFilter = Task.find({ ...filter, milestone: { $type: 'objectId' } }).cast(Task);
  const [total, completed, overdue, onTime, late, assigneeIds, activeMilestoneIds, milestoneTasks] = await Promise.all([
    Task.countDocuments(filter),
    Task.countDocuments({ ...filter, status: 'Done' }),
    Task.countDocuments({ ...filter, status: { $ne: 'Done' }, dueDate: { $lt: now } }),
    Task.countDocuments({ ...filter, status: 'Done', dueDate: { $type: 'date' }, completedAt: { $type: 'date' }, $expr: { $lte: ['$completedAt', '$dueDate'] } }),
    Task.countDocuments({ ...filter, status: 'Done', dueDate: { $type: 'date' }, completedAt: { $type: 'date' }, $expr: { $gt: ['$completedAt', '$dueDate'] } }),
    Task.distinct('assignee', filter),
    Milestone.distinct('_id', milestoneFilter),
    Task.aggregate([
      { $match: progressFilter },
      { $group: { _id: '$milestone', total: { $sum: 1 }, completed: { $sum: { $cond: [{ $eq: ['$status', 'Done'] }, 1, 0] } } } },
    ]),
  ]);
  const assignees = await User.find({ _id: { $in: assigneeIds } }).select('name role').sort({ name: 1 });
  const milestoneCount = activeMilestoneIds.length;
  const activeIds = new Set(activeMilestoneIds.map(String));
  const milestoneProgress = milestoneTasks.filter((item) => activeIds.has(String(item._id))).map((item) => ({ milestone: item._id, total: item.total, completed: item.completed, percent: (item.completed / item.total) * 100 }));
  const projectProgress = milestoneCount ? milestoneProgress.reduce((sum, item) => sum + item.percent, 0) / milestoneCount : 0;
  return res.json({ data: { total, completed, open: total - completed, overdue, completedOnTime: onTime, completedLate: late, assignees, milestoneCount, milestoneProgress, projectProgress } });
}

export async function getDashboardTaskSummary(req, res) {
  const timezone = req.user.timezone || 'UTC';
  const selectedMonth = req.query.month || new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit' }).format(new Date());
  if (typeof selectedMonth !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(selectedMonth)) return res.status(400).json({ error: { message: 'Invalid month' } });
  const page = Number(req.query.page ?? 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000) return res.status(400).json({ error: { message: 'Invalid page' } });
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const filter = Task.find(await taskQueryFor(req.user, { archivedAt: null })).cast(Task);
  const open = { $ne: ['$status', 'Done'] };
  const dueDay = { $dateToString: { date: '$dueDate', format: '%Y-%m-%d', timezone, onNull: null } };
  const overdue = { $and: [open, { $eq: [{ $type: '$dueDate' }, 'date'] }, { $lt: ['$dueDate', new Date()] }] };
  const todayDue = { $and: [open, { $eq: [dueDay, today] }] };
  const ongoing = { $in: ['$status', ['In Progress', 'Review', 'Testing']] };
  const createdMonth = { $eq: [{ $dateToString: { date: '$createdAt', format: '%Y-%m', timezone, onNull: null } }, selectedMonth] };
  const completedMonth = { $eq: [{ $dateToString: { date: '$completedAt', format: '%Y-%m', timezone, onNull: null } }, selectedMonth] };
  const completedWithDates = { $and: [{ $eq: ['$status', 'Done'] }, { $eq: [{ $type: '$dueDate' }, 'date'] }, { $eq: [{ $type: '$completedAt' }, 'date'] }] };
  const sum = (condition) => ({ $sum: { $cond: [condition, 1, 0] } });
  const listFields = { title: 1, ticketNumber: 1, project: 1, projectEpic: 1, status: 1, priority: 1, dueDate: 1, createdAt: 1, 'assignee._id': 1, 'assignee.name': 1, 'assignee.role': 1, 'createdBy._id': 1, 'createdBy.name': 1, 'createdBy.role': 1, 'accountableOwner._id': 1, 'accountableOwner.name': 1, 'accountableOwner.role': 1 };
  const list = (match, sort, limit, skip = 0) => [
    { $match: match }, { $sort: sort }, ...(skip ? [{ $skip: skip }] : []), { $limit: limit },
    { $lookup: { from: User.collection.name, localField: 'assignee', foreignField: '_id', as: 'assignee' } },
    { $unwind: { path: '$assignee', preserveNullAndEmptyArrays: true } },
    { $lookup: { from: User.collection.name, localField: 'createdBy', foreignField: '_id', as: 'createdBy' } },
    { $unwind: { path: '$createdBy', preserveNullAndEmptyArrays: true } },
    { $lookup: { from: User.collection.name, localField: 'accountableOwner', foreignField: '_id', as: 'accountableOwner' } },
    { $unwind: { path: '$accountableOwner', preserveNullAndEmptyArrays: true } },
    { $project: listFields },
  ];
  const [result] = await Task.aggregate([
    { $match: filter },
    { $set: { dashboardPriority: { $switch: { branches: [{ case: { $eq: ['$priority', 'Critical'] }, then: 0 }, { case: { $eq: ['$priority', 'High'] }, then: 1 }, { case: { $eq: ['$status', 'Blocked'] }, then: 2 }], default: 3 } }, dashboardDue: { $ifNull: ['$dueDate', '$createdAt'] } } },
    { $facet: {
      assignees: [{ $group: {
        _id: '$assignee', total: { $sum: 1 }, open: sum(open), done: sum({ $eq: ['$status', 'Done'] }), dueToday: sum(todayDue), overdue: sum(overdue),
        pending: sum({ $eq: ['$status', 'To Do'] }), critical: sum({ $and: [open, { $eq: ['$priority', 'Critical'] }] }), high: sum({ $and: [open, { $eq: ['$priority', 'High'] }] }), inProgress: sum({ $eq: ['$status', 'In Progress'] }),
        monthTotal: sum(createdMonth), monthDone: sum({ $and: [createdMonth, { $eq: ['$status', 'Done'] }] }), monthOngoing: sum({ $and: [createdMonth, ongoing] }), monthDelayed: sum({ $and: [createdMonth, overdue] }), monthPending: sum({ $and: [createdMonth, open, { $not: [ongoing] }, { $not: [overdue] }] }),
        onTime: sum({ $and: [completedWithDates, { $lte: ['$completedAt', '$dueDate'] }] }), late: sum({ $and: [completedWithDates, { $gt: ['$completedAt', '$dueDate'] }] }),
        monthOnTime: sum({ $and: [completedWithDates, completedMonth, { $lte: ['$completedAt', '$dueDate'] }] }), monthLate: sum({ $and: [completedWithDates, completedMonth, { $gt: ['$completedAt', '$dueDate'] }] }),
        escalations: sum({ $and: [open, { $or: [{ $eq: ['$status', 'Blocked'] }, { $and: [{ $eq: ['$priority', 'Critical'] }, overdue] }] }] }),
        highOrCritical: sum({ $and: [open, { $in: ['$priority', ['Critical', 'High']] }] }),
      } }],
      statuses: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
      priorityTasks: list({ status: { $ne: 'Done' } }, { dashboardPriority: 1, dashboardDue: 1, _id: 1 }, 8),
      criticalTasks: list({ priority: 'Critical' }, { createdAt: -1, _id: -1 }, 20, (page - 1) * 20),
      criticalCount: [{ $match: { priority: 'Critical' } }, { $count: 'total' }],
      myCriticalTasks: list({ priority: 'Critical', assignee: new mongoose.Types.ObjectId(req.user._id) }, { createdAt: -1, _id: -1 }, 20, (page - 1) * 20),
      myCriticalCount: [{ $match: { priority: 'Critical', assignee: new mongoose.Types.ObjectId(req.user._id) } }, { $count: 'total' }],
      escalations: list({ status: { $ne: 'Done' }, $expr: { $or: [{ $eq: ['$status', 'Blocked'] }, { $and: [{ $eq: ['$priority', 'Critical'] }, overdue] }] } }, { dashboardDue: 1, _id: 1 }, 6),
      decisions: [{ $match: { status: { $ne: 'Done' }, priority: { $in: ['Critical', 'High'] } } }, { $lookup: { from: User.collection.name, localField: 'assignee', foreignField: '_id', as: 'assignee' } }, { $unwind: '$assignee' }, { $match: { 'assignee.role': 'manager' } }, { $sort: { dashboardDue: 1, _id: 1 } }, { $limit: 8 }, { $project: listFields }],
      decisionCount: [{ $match: { status: { $ne: 'Done' }, priority: { $in: ['Critical', 'High'] } } }, { $lookup: { from: User.collection.name, localField: 'assignee', foreignField: '_id', as: 'assignee' } }, { $unwind: '$assignee' }, { $match: { 'assignee.role': 'manager' } }, { $count: 'total' }],
    } },
  ]);
  return res.json({ data: { ...result, criticalTotal: result.criticalCount[0]?.total || 0, myCriticalTotal: result.myCriticalCount[0]?.total || 0, decisionTotal: result.decisionCount[0]?.total || 0 }, meta: { page, limit: 20 } });
}

export async function listTasks(req, res) {
  if (req.query.status !== undefined && !TASK_STATUSES.includes(req.query.status)) return res.status(400).json({ error: { message: 'Invalid task status' } });
  const extra = req.query.status ? { status: req.query.status } : {};
  let projectPage;
  if (req.query.page !== undefined) {
    const page = Number(req.query.page);
    if (!Number.isSafeInteger(page) || page < 1 || page > 100000) return res.status(400).json({ error: { message: 'Invalid page' } });
    projectPage = page;
  }
  if (req.query.project !== undefined) {
    if (!mongoose.isValidObjectId(req.query.project)) return res.status(400).json({ error: { message: 'Invalid project ID' } });
    if (!(await findTaskProject(req.user, req.query.project, true))) return res.status(404).json({ error: { message: 'Project not found' } });
    projectPage ||= 1;
    extra.project = req.query.project;
    extra.archivedAt = null;
  }
  const pageLimit = Number(req.query.limit ?? 100);
  if (!Number.isSafeInteger(pageLimit) || pageLimit < 1 || pageLimit > 100 || (req.query.limit !== undefined && !projectPage)) return res.status(400).json({ error: { message: 'Enter a valid page size between 1 and 100' } });
  if (req.query.priority !== undefined) {
    if (!TASK_PRIORITIES.includes(req.query.priority)) return res.status(400).json({ error: { message: 'Invalid task priority' } });
    extra.priority = req.query.priority;
  }
  if (req.query.createdBy === 'me') extra.createdBy = req.user._id;
  if (req.query.assignedTo === 'me') {
    extra.assignee = req.user._id;
  }
  if (req.query.deadline === 'exceeded') {
    extra.status = { $ne: 'Done' };
    extra.dueDate = { $lt: new Date() };
  }
  if (canMonitorAllTasks(req.user) && req.query.group) {
    const users = await User.find({ status: 'active', role: req.query.group }).select('_id').limit(1000);
    extra.assignee = { $in: users.map((user) => user._id) };
  }

  const filter = await taskQueryFor(req.user, extra);
  let query = Task.find(filter)
    .populate({
      path: 'assignee',
      select: 'name email role status manager',
      populate: {
        path: 'manager',
        select: 'name email role status manager',
        populate: { path: 'manager', select: 'name email role status' },
      },
    })
    .populate('accountableOwner', 'name email role status')
    .populate('createdBy', 'name email role status')
    .populate('collaborators', 'name email role status')
    .populate('completedBy', 'name email role status')
    .populate('department project milestone', 'name code dueDate status')
    .sort({ createdAt: -1, _id: -1 });

  if (projectPage) query = query.skip((projectPage - 1) * pageLimit).limit(pageLimit);
  else query = query.limit(req.user.role === 'director' ? 1000 : 100);
  const [tasks, total] = await Promise.all([query, projectPage ? Task.countDocuments({ ...filter, archivedAt: null }) : Promise.resolve(undefined)]);

  return res.json({ data: await Promise.all(tasks.map(taskData)), ...(projectPage ? { meta: { page: projectPage, total, limit: pageLimit } } : {}) });
}

export async function listReviewQueue(req, res) {
  const tasks = await Task.find({ status: 'Review', $or: [{ project: { $ne: null }, createdBy: req.user._id }, { project: null, accountableOwner: req.user._id }] })
    .populate('assignee accountableOwner createdBy submittedForReviewBy', 'name email role')
    .sort({ submittedForReviewAt: 1 })
    .limit(100);
  return res.json({ data: await Promise.all(tasks.map(taskData)) });
}

export async function getMyCompletionSummary(req, res) {
  if (req.user.role !== 'manager') return res.status(403).json({ error: { message: 'Forbidden' } });
  const [summary] = await Task.aggregate([
    { $match: { assignee: req.user._id, status: 'Done', archivedAt: null, dueDate: { $type: 'date' }, completedAt: { $type: 'date' } } },
    { $group: {
      _id: null,
      onTime: { $sum: { $cond: [{ $lte: ['$completedAt', '$dueDate'] }, 1, 0] } },
      late: { $sum: { $cond: [{ $gt: ['$completedAt', '$dueDate'] }, 1, 0] } },
    } },
  ]);
  return res.json({ data: { onTime: summary?.onTime || 0, late: summary?.late || 0 } });
}

export async function listTaskLeaderboard(req, res) {
  const range = monthRange(req.query.month);
  if (!range) return res.status(400).json({ error: { message: 'Select a valid month' } });
  const level = String(req.query.level || 'individual').trim();
  const levelConfig = LEADERBOARD_LEVELS[level];
  if (!levelConfig) return res.status(400).json({ error: { message: 'Select a valid leaderboard level' } });
  const page = Number(req.query.page ?? 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000) return res.status(400).json({ error: { message: 'Select a valid page' } });
  const limit = 50;

  const userFilter = {
    status: 'active',
    ...(levelConfig.roles ? { role: { $in: levelConfig.roles } } : { role: { $nin: levelConfig.excludedRoles } }),
  };
  if (!canMonitorAllTasks(req.user)) userFilter._id = { $in: (await allDescendantIds(req.user._id)).map((id) => new mongoose.Types.ObjectId(id)) };
  const now = new Date();
  const [result] = await User.aggregate([
    { $match: userFilter },
    { $lookup: { from: Task.collection.name, let: { person: '$_id' }, pipeline: [
      { $match: { archivedAt: null, createdAt: { $gte: range.start, $lt: range.end }, $expr: { $eq: ['$assignee', '$$person'] } } },
      { $group: {
      _id: null,
      assigned: { $sum: 1 },
      completed: { $sum: { $cond: [{ $eq: ['$status', 'Done'] }, 1, 0] } },
      onTime: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'Done'] }, { $ne: [{ $ifNull: ['$dueDate', null] }, null] }, { $ne: [{ $ifNull: ['$completedAt', null] }, null] }, { $lte: ['$completedAt', '$dueDate'] }] }, 1, 0] } },
      delayed: { $sum: { $cond: [{ $and: [{ $ne: [{ $ifNull: ['$dueDate', null] }, null] }, { $or: [{ $and: [{ $eq: ['$status', 'Done'] }, { $ne: [{ $ifNull: ['$completedAt', null] }, null] }, { $gt: ['$completedAt', '$dueDate'] }] }, { $and: [{ $ne: ['$status', 'Done'] }, { $lt: ['$dueDate', now] }] }] }] }, 1, 0] } },
      } },
    ], as: 'taskTotals' } },
    { $set: {
      assigned: { $ifNull: [{ $first: '$taskTotals.assigned' }, 0] },
      completed: { $ifNull: [{ $first: '$taskTotals.completed' }, 0] },
      onTime: { $ifNull: [{ $first: '$taskTotals.onTime' }, 0] },
      delayed: { $ifNull: [{ $first: '$taskTotals.delayed' }, 0] },
    } },
    { $sort: { onTime: -1, completed: -1, delayed: 1, name: 1, _id: 1 } },
    { $facet: {
      data: [{ $skip: (page - 1) * limit }, { $limit: limit }, { $project: { _id: 1, name: 1, role: 1, assigned: 1, completed: 1, onTime: 1, delayed: 1 } }],
      total: [{ $count: 'count' }],
    } },
  ]);
  const data = (result?.data || []).map(({ _id, name, role, ...counts }, index) => ({ rank: (page - 1) * limit + index + 1, user: { _id, name, role }, ...counts }));
  return res.json({ data, meta: { month: range.month, level, page, limit, total: result?.total?.[0]?.count || 0 } });
}

export async function getTask(req, res) {
  const task = await findReviewableTask(req.user, req.params.id);
  if (!task) {
    return res.status(404).json({ error: { message: 'Task not found' } });
  }

  await populateTask(task);
  const data = await taskData(task);
  if (task.parentTask) {
    const parent = await Task.findOne(await taskQueryFor(req.user, { _id: task.parentTask })).select('ticketNumber title status assignee accountableOwner').lean();
    if (parent) data.parentTask = parent;
  }
  return res.json({ data });
}

export async function listTaskChildren(req, res) {
  const tasks = await Task.find(await taskQueryFor(req.user, { parentTask: req.params.id }))
    .populate('assignee accountableOwner', 'name email role status')
    .sort({ dueDate: 1, createdAt: 1 })
    .limit(100);
  return res.json({ data: await Promise.all(tasks.map(taskData)) });
}

export async function createTask(req, res) {
  if (!req.body.project && !canAssignTasks(req.user)) {
    return res.status(403).json({ error: { message: 'Forbidden' } });
  }
  const requestKey = req.get?.('Idempotency-Key');
  if (requestKey !== undefined && !/^[A-Za-z0-9_-]{16,128}$/.test(requestKey)) return res.status(400).json({ error: { message: 'Invalid idempotency key' } });
  const requestHash = requestKey ? createHash('sha256').update(JSON.stringify(req.body)).digest('hex') : undefined;
  if (requestKey) {
    const previous = await Task.findOne({ createdBy: req.user._id, creationRequestKey: requestKey }).setOptions({ withArchived: true }).select('+creationRequestHash');
    if (previous) {
      if (previous.creationRequestHash !== requestHash) return res.status(409).json({ error: { message: 'This idempotency key was used for a different request' } });
      await populateTask(previous);
      return res.status(200).json({ data: await taskData(previous) });
    }
  }

  if (!req.body.title?.trim()) {
    return res.status(400).json({ error: { message: 'Task title is required' } });
  }
  if (req.body.status !== undefined && !TASK_STATUSES.includes(req.body.status)) {
    return res.status(400).json({ error: { message: 'Select a valid task status' } });
  }
  if (req.body.status === 'Done') {
    return res.status(400).json({ error: { message: 'New tasks must be approved after review before completion' } });
  }
  if (req.body.status === 'Review') {
    return res.status(400).json({ error: { message: 'The assignee must submit work before review' } });
  }

  const project = req.body.project ? await findTaskProject(req.user, req.body.project) : null;
  if (req.body.project && !project) return res.status(403).json({ error: { message: 'Only the project owner or collaborators can create project tasks' } });
  const projectAssignees = project ? await projectTaskPeople(project, [req.body.assignee]) : null;
  const assignee = project ? (projectAssignees?.length ? { _id: projectAssignees[0] } : null) : await findAssignee(req.user, req.body.assignee);
  if (!assignee) {
    return res.status(400).json({ error: { message: project ? 'Select an active project owner or collaborator' : 'Select an active user from your team' } });
  }
  if (project && userId(assignee) === userId(req.user)) return res.status(400).json({ error: { message: 'The task creator cannot be the assignee' } });

  const collaborators = project ? await projectTaskPeople(project, req.body.collaborators) : await findCollaborators(req.user, req.body.collaborators, assignee._id);
  if (collaborators === null) {
    return res.status(400).json({ error: { message: 'Select active collaborators from your team' } });
  }

  const task = new Task({
    createdBy: req.user._id,
    assignee: assignee._id,
    accountableOwner: req.user._id,
    collaborators: (collaborators || []).filter((person) => userId(person) !== userId(assignee._id)),
    ...(requestKey && { creationRequestKey: requestKey, creationRequestHash: requestHash }),
  });
  const structureError = await applyTaskStructure(task, req.body, req.user);
  if (structureError) return res.status(400).json({ error: { message: structureError } });
  const accessUsers = project ? await projectTaskPeople(project, req.body.accessUsers, true) : await findCollaborators(req.user, req.body.accessUsers, assignee._id);
  if (accessUsers === null) return res.status(400).json({ error: { message: 'Select active access users from your team' } });
  task.accessUsers = (accessUsers || []).filter((person) => userId(person) !== userId(assignee._id));
  patchTask(task, req.body, req.user._id);
  addAssignment(task, 'assigned', assignee._id, req.user._id, undefined, String(req.body.assignmentReason || '').trim());
  addActivity(task, 'created', req.user._id, 'Task created and assigned');
  addNotificationEvent(task, [task.assignee, ...(task.collaborators || []), ...(task.accessUsers || [])].filter((user) => userId(user) !== userId(req.user)), {
    title: `Task assigned: ${task.ticketNumber || task._id}`,
    body: `${req.user.name || 'A task owner'} created "${task.title}". Open the task to view the details.`,
    metadata: notificationMetadata('task.created', task._id, req.user),
  });
  try { await task.save(); }
  catch (error) {
    if (requestKey && error.code === 11000 && error.keyPattern?.creationRequestKey) {
      const previous = await Task.findOne({ createdBy: req.user._id, creationRequestKey: requestKey }).setOptions({ withArchived: true }).select('+creationRequestHash');
      if (!previous || previous.creationRequestHash !== requestHash) return res.status(409).json({ error: { message: 'This idempotency key was used for a different request' } });
      await populateTask(previous);
      return res.status(200).json({ data: await taskData(previous) });
    }
    throw error;
  }
  try { await recordAudit('task', task._id, 'created', req.user._id, 'Task created'); }
  catch { console.error('Task created but audit record could not be written'); }
  await populateTask(task);
  return res.status(201).json({ data: await taskData(task) });
}

export async function updateTask(req, res) {
  const task = req.body.status === 'Done' ? await findReviewableTask(req.user, req.params.id) : await Task.findOne(await taskQueryFor(req.user, { _id: req.params.id }));
  if (!task) {
    return res.status(404).json({ error: { message: 'Task not found' } });
  }
  const reviewDecision = req.body.status === 'Done' && Object.keys(req.body).every((field) => ['status', 'approvalComment'].includes(field));
  const isReviewer = reviewDecision && await canApproveTask(req.user, task);
  if (!canUpdateTask(req.user, task) && !isReviewer) {
    return res.status(403).json({ error: { message: 'Only task participants can update this task' } });
  }
  const hasTaskDetailChanges = Object.keys(req.body).some((field) => !['status', 'assignee', 'assignmentReason'].includes(field));
  if (hasTaskDetailChanges && !canEditTaskDetails(req.user, task) && !isReviewer) {
    return res.status(403).json({ error: { message: 'Only the assigned user can update task details' } });
  }
  if (task.status === 'Done') {
    return res.status(409).json({ error: { message: 'Completed tasks cannot be edited' } });
  }
  if (isReadOnlyTaskUser(req.user, task) && !isReviewer) return res.status(403).json({ error: { message: 'This task was shared with you as read-only' } });
  if (req.body.project !== undefined && userId(req.body.project) !== userId(task.project)) {
    return res.status(403).json({ error: { message: 'The project cannot be changed after task creation' } });
  }

  task.accountableOwner ||= task.assignee;
  const previousAssignee = task.assignee;
  const previousStatus = task.status;

  if (req.body.priority !== undefined || req.body.dueDate !== undefined) {
    return res.status(403).json({ error: { message: 'Deadline and priority cannot be changed after task creation' } });
  }

  if (req.body.status !== undefined && !TASK_STATUSES.includes(req.body.status)) {
    return res.status(400).json({ error: { message: 'Select a valid task status' } });
  }
  if (req.body.status === 'Review') {
    return res.status(400).json({ error: { message: 'Use the submission form to provide review details and attachments' } });
  }
  if (previousStatus === 'Review' && req.body.status !== undefined && req.body.status !== 'Done') {
    return res.status(409).json({ error: { message: 'Approve or decline the submission before changing the task status' } });
  }
  if (previousStatus === 'Review' && req.body.assignee !== undefined && userId(req.body.assignee) !== userId(task.assignee)) {
    return res.status(409).json({ error: { message: 'Approve or decline the submission before reassigning this task' } });
  }
  if (req.body.status !== undefined && !['Review', 'Done'].includes(req.body.status) && userId(req.user) !== userId(task.assignee) && !canEditTaskDetails(req.user, task)) {
    return res.status(403).json({ error: { message: 'Only the assigned user can change task status' } });
  }
  if (req.body.status === 'Review' && !canSubmitTaskForReview(req.user, task)) {
    return res.status(403).json({ error: { message: 'Only the assigned user can submit work for task-owner approval' } });
  }
  if (req.body.status === 'Done') {
    if (previousStatus !== 'Review') {
      return res.status(409).json({ error: { message: 'Submit the task for review before approval' } });
    }
    if (!isReviewer) {
      return res.status(403).json({ error: { message: 'Only the task creator, or the accountable owner for tasks without a project, can approve completion' } });
    }
    const approvalComment = String(req.body.approvalComment || '').trim();
    if (approvalComment.length > 2000) return res.status(400).json({ error: { message: 'Approval message is too long' } });
    const submission = latestPendingSubmission(task);
    if (!submission) return res.status(409).json({ error: { message: 'The assignee must submit work before a review decision' } });
    if (userId(submission.submittedBy) !== userId(task.assignee)) {
      return res.status(409).json({ error: { message: 'Decline this submission and ask the current assignee to submit their work' } });
    }
    submission.decision = 'approved';
    submission.decisionComment = approvalComment;
    submission.decidedBy = req.user._id;
    submission.decidedAt = new Date();
  }

  const targetProjectId = req.body.project !== undefined ? req.body.project : task.project;
  const needsProjectPeople = targetProjectId && (req.body.project !== undefined || req.body.assignee !== undefined || req.body.collaborators !== undefined || req.body.accessUsers !== undefined);
  const targetProject = needsProjectPeople ? await findTaskProject(req.user, userId(targetProjectId)) : null;
  if (needsProjectPeople && !targetProject) return res.status(403).json({ error: { message: 'Only the project owner or collaborators can manage project task assignments' } });
  if (targetProject && req.body.project !== undefined) {
    const assignees = await projectTaskPeople(targetProject, [req.body.assignee ?? task.assignee]);
    if (!assignees?.length) return res.status(400).json({ error: { message: 'Select an active project owner or collaborator as assignee' } });
  }

  if (req.body.assignee !== undefined) {
    if (!canAssignTasks(req.user) && !(task.project && userId(task.createdBy) === userId(req.user))) {
      return res.status(403).json({ error: { message: 'Forbidden' } });
    }
    if (![task.assignee, task.createdBy, task.accountableOwner].some((person) => userId(person) === userId(req.user))) {
      return res.status(403).json({ error: { message: 'Only the assignee, creator or accountable owner can reassign this task' } });
    }
    if (task.project && userId(req.body.assignee) === userId(task.createdBy)) return res.status(400).json({ error: { message: 'The task creator cannot be the assignee' } });

    if (userId(task.assignee) !== String(req.body.assignee)) {
      const projectAssignees = targetProject ? await projectTaskPeople(targetProject, [req.body.assignee]) : null;
      const assignee = targetProject ? (projectAssignees?.length ? { _id: projectAssignees[0] } : null) : await findAssignee(req.user, req.body.assignee);
      if (!assignee) {
        return res.status(400).json({ error: { message: 'Select an active user from your team' } });
      }
      task.assignee = assignee._id;
      addAssignment(task, 'reassigned', assignee._id, req.user._id, previousAssignee, String(req.body.assignmentReason || '').trim());
      addActivity(task, 'reassigned', req.user._id, 'Task reassigned');
    }
  }

  if (req.body.collaborators !== undefined) {
    const collaborators = targetProject ? await projectTaskPeople(targetProject, req.body.collaborators) : await findCollaborators(req.user, req.body.collaborators, task.assignee);
    if (collaborators === null) {
      return res.status(400).json({ error: { message: 'Select active collaborators from your team' } });
    }
    task.collaborators = collaborators.filter((person) => userId(person) !== userId(task.assignee));
    addActivity(task, 'collaborators-changed', req.user._id, 'Collaborators updated');
  }
  if (req.body.accessUsers !== undefined) {
    if (!canAssignTasks(req.user)) return res.status(403).json({ error: { message: 'Forbidden' } });
    const accessUsers = targetProject ? await projectTaskPeople(targetProject, req.body.accessUsers, true) : await findCollaborators(req.user, req.body.accessUsers, task.assignee);
    if (accessUsers === null) return res.status(400).json({ error: { message: 'Select active access users from your team' } });
    task.accessUsers = accessUsers.filter((person) => userId(person) !== userId(task.assignee));
    addActivity(task, 'access-changed', req.user._id, 'Read-only task access updated');
  }

  const structureError = await applyTaskStructure(task, req.body, req.user);
  if (structureError) return res.status(400).json({ error: { message: structureError } });

  patchTask(task, req.body, req.user._id);
  if (previousStatus !== task.status) {
    addActivity(task, 'status-changed', req.user._id, `Status changed from ${previousStatus} to ${task.status}`);
    if (task.status === 'Review') {
      task.submittedForReviewAt = new Date();
      task.submittedForReviewBy = req.user._id;
      addActivity(task, 'submitted-for-review', req.user._id, 'Task submitted for approval');
    }
    if (task.status === 'Done') {
      task.approvedAt = new Date();
      task.approvedBy = req.user._id;
      addActivity(task, 'approved', req.user._id, 'Task approved and completed');
    }
  }
  await populateTask(task);
  if (previousStatus !== task.status) {
    await queueTaskStatusChange(task, req.user, previousStatus);
  } else {
    const recipients = await taskNoteRecipientIds(task, req.user._id);
    if (userId(previousAssignee) && userId(previousAssignee) !== userId(req.user)) recipients.push(previousAssignee);
    addNotificationEvent(task, recipients, {
      title: `Task updated: ${task.ticketNumber}`,
      body: `${req.user.name || 'A task member'} updated "${task.title}". Open the task to review the latest details.`,
      metadata: notificationMetadata('task.updated', task._id, req.user),
    });
  }
  await task.save();
  await recordAudit('task', task._id, task.status === 'Done' ? 'approved' : 'updated', req.user._id, task.activity?.at(-1)?.details || 'Task updated');
  return res.json({ data: await taskData(task) });
}

export async function submitTaskForReview(req, res) {
  const task = await Task.findOne(await taskQueryFor(req.user, { _id: req.params.id }));
  if (!task) return res.status(404).json({ error: { message: 'Task not found' } });
  if (task.status === 'Done') return res.status(409).json({ error: { message: 'Completed tasks cannot be submitted' } });
  if (task.status === 'Review' && latestPendingSubmission(task)) return res.status(409).json({ error: { message: 'This task is already awaiting approval' } });
  if (!canSubmitTaskForReview(req.user, task)) {
    return res.status(403).json({ error: { message: 'Only the assigned user can submit work for task-owner approval' } });
  }
  if (task.project && userId(task.createdBy) === userId(task.assignee)) {
    return res.status(409).json({ error: { message: 'Reassign this task before submitting it for review' } });
  }

  const description = String(req.body.description || '').trim();
  if (!description) return res.status(400).json({ error: { message: 'Add a submission description' } });
  if (description.length > 2000) return res.status(400).json({ error: { message: 'Submission description is too long' } });

  const previousStatus = task.status;
  task.reviewSubmissions ||= [];
  task.reviewSubmissions.push({
    description,
    attachments: cleanAttachments(req.body.attachments),
    submittedBy: req.user._id,
    decision: 'pending',
  });
  task.status = 'Review';
  task.submittedForReviewAt = new Date();
  task.submittedForReviewBy = req.user._id;
  if (previousStatus !== 'Review') addActivity(task, 'status-changed', req.user._id, `Status changed from ${previousStatus} to Review`);
  addActivity(task, 'submitted-for-review', req.user._id, 'Task submitted for approval');
  await populateTask(task);
  await queueTaskStatusChange(task, req.user, previousStatus);
  await task.save();
  await recordAudit('task', task._id, 'submitted-for-review', req.user._id, 'Task submitted for approval');
  return res.json({ data: await taskData(task) });
}

export async function rejectTask(req, res) {
  const task = await findReviewableTask(req.user, req.params.id);
  if (!task) return res.status(404).json({ error: { message: 'Task not found' } });
  if (task.status !== 'Review') return res.status(409).json({ error: { message: 'Only tasks in review can be rejected' } });
  if (!canRejectTask(req.user, task)) return res.status(403).json({ error: { message: 'Only the task creator, or the accountable owner for tasks without a project, can reject this task' } });
  const comment = String(req.body.comment || '').trim();
  if (!comment) return res.status(400).json({ error: { message: 'A rejection comment is required' } });
  const submission = latestPendingSubmission(task);
  if (!submission) return res.status(409).json({ error: { message: 'The assignee must submit work before a review decision' } });

  const previousStatus = task.status;
  task.status = 'In Progress';
  task.reviewRejections ||= [];
  task.reviewRejections.push({ comment, rejectedBy: req.user._id });
  submission.decision = 'declined';
  submission.decisionComment = comment;
  submission.decidedBy = req.user._id;
  submission.decidedAt = new Date();
  addActivity(task, 'rejected', req.user._id, comment);
  await populateTask(task);
  await queueTaskStatusChange(task, req.user, previousStatus);
  await task.save();
  await recordAudit('task', task._id, 'rejected', req.user._id, comment);
  return res.json({ data: await taskData(task) });
}

export async function addTaskNote(req, res) {
  const task = await Task.findOne(await taskQueryFor(req.user, { _id: req.params.id }));
  if (!task) {
    return res.status(404).json({ error: { message: 'Task not found' } });
  }
  if (task.status === 'Done') {
    return res.status(409).json({ error: { message: 'Completed tasks cannot be edited' } });
  }
  if (task.status === 'Review') {
    return res.status(409).json({ error: { message: 'Notes are locked while the task is awaiting approval' } });
  }
  if (!canUpdateTask(req.user, task)) {
    return res.status(403).json({ error: { message: 'Only task participants can update this task' } });
  }
  if (isReadOnlyTaskUser(req.user, task)) return res.status(403).json({ error: { message: 'This task was shared with you as read-only' } });

  if (!req.body.title?.trim() || !req.body.description?.trim()) {
    return res.status(400).json({ error: { message: 'Note title and description are required' } });
  }

  const subject = req.body.title.trim();
  task.notes.push({
    title: subject,
    description: req.body.description.trim(),
    attachments: cleanAttachments(req.body.attachments),
    createdBy: req.user._id,
  });
  addActivity(task, 'note-added', req.user._id, `Added note: ${subject}`);
  await populateTask(task);
  const recipients = await taskNoteRecipientIds(task, req.user._id);
  addNotificationEvent(task, recipients, {
    title: `Task note added: ${task.ticketNumber}`,
    body: `${req.user.name || 'A task member'} added "${subject}" to ${task.title}`,
    metadata: notificationMetadata('task.note', task._id, req.user),
  });
  await task.save();
  await recordAudit('task', task._id, 'note-added', req.user._id, 'Task note added');
  return res.status(201).json({ data: await taskData(task) });
}

export async function delegateTask(req, res) {
  if (!canAssignTasks(req.user)) {
    return res.status(403).json({ error: { message: 'Forbidden' } });
  }

  const requestKey = req.get?.('Idempotency-Key');
  if (requestKey !== undefined && !/^[A-Za-z0-9_-]{16,128}$/.test(requestKey)) return res.status(400).json({ error: { message: 'Invalid idempotency key' } });
  const requestHash = requestKey ? createHash('sha256').update(JSON.stringify([req.params.id, req.body])).digest('hex') : undefined;
  if (requestKey) {
    const previous = await Task.findOne({ createdBy: req.user._id, creationRequestKey: requestKey }).setOptions({ withArchived: true }).select('+creationRequestHash');
    if (previous) {
      if (previous.creationRequestHash !== requestHash) return res.status(409).json({ error: { message: 'This idempotency key was used for a different request' } });
      await populateTask(previous);
      return res.status(200).json({ data: await taskData(previous) });
    }
  }

  const parentTask = await Task.findOne(await taskQueryFor(req.user, { _id: req.params.id }));
  if (!parentTask) return res.status(404).json({ error: { message: 'Task not found' } });
  if (parentTask.status === 'Done') return res.status(409).json({ error: { message: 'Completed tasks cannot be delegated' } });
  if (!canManageAllTasks(req.user) && userId(parentTask.assignee) !== userId(req.user) && userId(parentTask.accountableOwner) !== userId(req.user)) {
    return res.status(403).json({ error: { message: 'Only the responsible owner can delegate this task' } });
  }
  if (!req.body.title?.trim()) return res.status(400).json({ error: { message: 'Delegated task title is required' } });
  if (req.body.project !== undefined && userId(req.body.project) !== userId(parentTask.project)) {
    return res.status(403).json({ error: { message: 'Delegated tasks must use the same project as their parent' } });
  }

  const project = parentTask.project ? await findTaskProject(req.user, userId(parentTask.project)) : null;
  if (parentTask.project && !project) return res.status(403).json({ error: { message: 'Only the project owner or collaborators can create project tasks' } });
  const projectAssignees = project ? await projectTaskPeople(project, [req.body.assignee]) : null;
  const assignee = project ? (projectAssignees?.length ? { _id: projectAssignees[0] } : null) : await findAssignee(req.user, req.body.assignee);
  if (!assignee) return res.status(400).json({ error: { message: 'Select an active user from your team' } });
  if (project && userId(assignee) === userId(req.user)) return res.status(400).json({ error: { message: 'The task creator cannot be the assignee' } });
  const collaborators = project ? await projectTaskPeople(project, req.body.collaborators) : await findCollaborators(req.user, req.body.collaborators, assignee._id);
  if (collaborators === null) return res.status(400).json({ error: { message: 'Select active collaborators from your team' } });

  const childDueDate = req.body.dueDate ? new Date(req.body.dueDate) : undefined;
  if (childDueDate && Number.isNaN(childDueDate.getTime())) return res.status(400).json({ error: { message: 'Select a valid deadline' } });
  if (childDueDate && parentTask.dueDate && childDueDate > parentTask.dueDate) {
    return res.status(400).json({ error: { message: 'A delegated task deadline cannot be later than its parent task' } });
  }

  const task = new Task({
    createdBy: req.user._id,
    assignee: assignee._id,
    accountableOwner: parentTask.accountableOwner || parentTask.assignee,
    collaborators: (collaborators || []).filter((person) => userId(person) !== userId(assignee._id)),
    parentTask: parentTask._id,
    department: parentTask.department,
    project: parentTask.project,
    milestone: parentTask.milestone,
    ...(requestKey && { creationRequestKey: requestKey, creationRequestHash: requestHash }),
  });
  const structureError = await applyTaskStructure(task, req.body, req.user);
  if (structureError) return res.status(400).json({ error: { message: structureError } });
  patchTask(task, { ...req.body, status: undefined }, req.user._id);
  addAssignment(task, 'delegated', assignee._id, req.user._id, undefined, String(req.body.assignmentReason || '').trim());
  addActivity(task, 'created', req.user._id, 'Delegated task created');
  addActivity(task, 'delegated', req.user._id, 'Delegated task created');
  addActivity(parentTask, 'delegated', req.user._id, `Delegated work to ${userLabel(assignee)}`);
  addNotificationEvent(task, [task.assignee, task.accountableOwner, ...(task.collaborators || [])].filter((user) => userId(user) !== userId(req.user)), {
    title: `Delegated task: ${task.ticketNumber || task._id}`,
    body: `${req.user.name || 'A task owner'} delegated "${task.title}". Open the task to view the details.`,
    metadata: notificationMetadata('task.delegated', task._id, req.user),
  });
  try {
    await mongoose.connection.transaction(async (session) => {
      await task.save({ session });
      await parentTask.save({ session });
      await recordAudit('task', task._id, 'delegated', req.user._id, 'Delegated task created', session);
      await recordAudit('task', parentTask._id, 'delegated', req.user._id, 'Delegated work created', session);
    });
  } catch (error) {
    if (requestKey && error.code === 11000 && error.keyPattern?.creationRequestKey) {
      const previous = await Task.findOne({ createdBy: req.user._id, creationRequestKey: requestKey }).setOptions({ withArchived: true }).select('+creationRequestHash');
      if (!previous || previous.creationRequestHash !== requestHash) return res.status(409).json({ error: { message: 'This idempotency key was used for a different request' } });
      await populateTask(previous);
      return res.status(200).json({ data: await taskData(previous) });
    }
    throw error;
  }
  await populateTask(task);
  return res.status(201).json({ data: await taskData(task) });
}

export async function deleteTask(req, res) {
  const task = await Task.findOne({ _id: req.params.id });
  if (!task) {
    return res.status(404).json({ error: { message: 'Task not found' } });
  }
  const isTaskOwner = userId(task.createdBy) === userId(req.user);
  if (canMonitorAllTasks(req.user) || !isTaskOwner) {
    return res.status(403).json({ error: { message: 'Only the task owner can delete this task' } });
  }
  task.archivedAt = new Date();
  task.archivedBy = req.user._id;
  task.archiveReason = String(req.body?.reason || '').trim();
  addActivity(task, 'archived', req.user._id, 'Task archived by owner');
  await task.save();
  await recordAudit('task', task._id, 'archived', req.user._id, task.archiveReason || 'Task archived');
  return res.json({ data: { id: req.params.id, archivedAt: task.archivedAt } });
}

export async function listArchivedTasks(req, res) {
  const filter = { archivedAt: { $ne: null }, ...(canMonitorAllTasks(req.user) ? {} : { createdBy: req.user._id }) };
  const tasks = await Task.find(filter).setOptions({ withArchived: true }).sort({ archivedAt: -1 }).limit(100);
  return res.json({ data: await Promise.all(tasks.map(taskData)) });
}

export async function restoreTask(req, res) {
  if (canMonitorAllTasks(req.user)) return res.status(403).json({ error: { message: 'Administrators have read-only task access' } });
  const task = await Task.findOne({ _id: req.params.id, createdBy: req.user._id, archivedAt: { $ne: null } }).setOptions({ withArchived: true });
  if (!task) return res.status(404).json({ error: { message: 'Archived task not found' } });
  task.archivedAt = undefined;
  task.archivedBy = undefined;
  task.archiveReason = undefined;
  addActivity(task, 'restored', req.user._id, 'Task restored by creator');
  await task.save();
  await recordAudit('task', task._id, 'restored', req.user._id, 'Task restored');
  return res.json({ data: await taskData(task) });
}

export async function listTaskAudit(req, res) {
  const task = await Task.findOne(await taskQueryFor(req.user, { _id: req.params.id }));
  if (!task) return res.status(404).json({ error: { message: 'Task not found' } });
  const logs = await AuditLog.find({ entityType: 'task', entityId: task._id }).populate('actor', 'name email role').sort({ createdAt: -1 }).limit(200);
  return res.json({ data: logs });
}
