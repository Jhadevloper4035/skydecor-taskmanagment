import { Department } from '../models/department.model.js';
import { Milestone } from '../models/milestone.model.js';
import { Project } from '../models/project.model.js';
import { User } from '../models/user.model.js';
import mongoose from 'mongoose';
import { createHash, randomInt } from 'node:crypto';
import { descendantIds } from '../services/hierarchy.service.js';
import { recordAudit } from '../services/audit.service.js';
import { signAttachmentUrls, trustedAttachment } from '../services/upload.service.js';

const ADMIN_ROLES = ['admin'];

function canManageStructure(user) {
  return ADMIN_ROLES.includes(user.role);
}

function ids(value) {
  if (!Array.isArray(value)) return null;
  const uniqueIds = [...new Set(value.map((id) => String(id || '').trim()).filter(Boolean))];
  return uniqueIds.length <= 100 ? uniqueIds : null;
}

function departmentPeople(value) {
  if (value === undefined) return [];
  return ids(value);
}

async function validateDepartmentPeople({ manager, teamLeads, teamMembers }) {
  const selected = [...new Set([manager, ...teamLeads, ...teamMembers].filter(Boolean))];
  if (!selected.length) return { people: [], error: '' };
  if (selected.length > 100 || selected.some((id) => !mongoose.isValidObjectId(id))) return { error: 'Select up to 100 valid department people' };

  const people = await User.find({ _id: { $in: selected }, status: 'active' }).select('_id role department').limit(100);
  if (people.length !== selected.length) return { error: 'Select active department people' };

  const byId = new Map(people.map((person) => [String(person._id), person]));
  if (manager && !['director', 'manager'].includes(byId.get(manager)?.role)) return { error: 'Select an active director or manager' };
  if (teamLeads.some((id) => byId.get(id)?.role !== 'team-lead')) return { error: 'Select active team leads' };
  if (teamMembers.some((id) => ['admin', 'superadmin', 'director', 'manager', 'team-lead'].includes(byId.get(id)?.role))) return { error: 'Select active team members' };
  if (people.some((person) => person.department)) return { error: 'One or more people already belong to a department' };

  return { people, error: '' };
}

async function activeUsers(value) {
  const userIds = ids(value);
  if (userIds === null) return null;
  const users = await User.find({ _id: { $in: userIds }, status: 'active' }).select('_id').limit(100);
  return users.length === userIds.length ? users.map((user) => user._id) : null;
}

function projectRecipientIds(project, actorId) {
  const actor = String(actorId);
  return [...new Set([project.owner, ...(project.members || []), ...(project.viewers || [])]
    .map((user) => String(user?._id || user || ''))
    .filter((user) => user && user !== actor))];
}

function projectNotificationMetadata(type, project, actor, extra = {}) {
  return {
    type,
    projectId: project._id,
    fromName: actor.name || actor.email || 'User',
    fromRole: actor.role,
    ...extra,
  };
}

async function hasEligibleMilestoneApprover(project, submitterId) {
  const reviewerIds = [project.owner, ...(project.members || [])].filter((member) => member && String(member) !== String(submitterId));
  return reviewerIds.length > 0 && Boolean(await User.exists({ _id: { $in: reviewerIds }, status: 'active', role: { $nin: ['admin', 'superadmin'] } }));
}

export async function listDepartments(req, res) {
  const page = req.query.page === undefined ? null : Number(req.query.page);
  if (page !== null && (!Number.isSafeInteger(page) || page < 1 || page > 100000)) return res.status(400).json({ error: { message: 'Invalid page' } });
  let query = Department.find({ status: 'active' }).populate('manager', 'name role status').sort({ name: 1, _id: 1 });
  query = page === null ? query.limit(200) : query.skip((page - 1) * 20).limit(20);
  const [departments, total] = await Promise.all([query, page === null ? Promise.resolve(undefined) : Department.countDocuments({ status: 'active' })]);
  return res.json({ data: departments, ...(page !== null ? { meta: { page, limit: 20, total } } : {}) });
}

export async function createDepartment(req, res) {
  if (!canManageStructure(req.user)) return res.status(403).json({ error: { message: 'Forbidden' } });
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  const code = typeof req.body.code === 'string' ? req.body.code.trim().toUpperCase() : '';
  const manager = typeof req.body.manager === 'string' ? req.body.manager : '';
  const teamLeads = departmentPeople(req.body.teamLeads);
  const teamMembers = departmentPeople(req.body.teamMembers);
  if (!name || name.length > 120 || !/^[A-Z0-9][A-Z0-9_-]{1,29}$/.test(code) || (req.body.manager !== undefined && typeof req.body.manager !== 'string') || teamLeads === null || teamMembers === null || (manager && !mongoose.isValidObjectId(manager))) return res.status(400).json({ error: { message: 'Enter a department name, valid code, and department people' } });
  const { people, error } = await validateDepartmentPeople({ manager, teamLeads, teamMembers });
  if (error) return res.status(400).json({ error: { message: error } });
  let department;
  try { department = await Department.create({ name, code, ...(manager && { manager }) }); }
  catch (error) { if (error.code === 11000) return res.status(409).json({ error: { message: 'A department with this name or code already exists' } }); throw error; }
  if (people.length) {
    await User.updateMany({ _id: { $in: people.map((person) => person._id) }, department: null }, { department: department._id });
    await Promise.all(people.map((person) => recordAudit('user', person._id, 'department-changed', req.user._id, 'User department assignment changed')));
  }
  await recordAudit('department', department._id, 'created', req.user._id);
  await department.populate('manager', 'name email role status');
  return res.status(201).json({ data: department });
}

export async function listProjects(req, res) {
  const filter = { status: 'active' };
  if (!canManageStructure(req.user)) filter.$or = [{ owner: req.user._id }, { members: req.user._id }, { viewers: req.user._id }];
  const paginated = req.query.page !== undefined;
  if (req.query.meetingEligible !== undefined) {
    if (req.query.meetingEligible !== 'true' || !paginated) return res.status(400).json({ error: { message: 'Invalid meeting project filter' } });
    filter.$or = [{ owner: req.user._id }, { members: req.user._id }];
  }
  if (paginated) {
    const page = Number(req.query.page);
    if (!Number.isSafeInteger(page) || page < 1 || page > 100000) return res.status(400).json({ error: { message: 'Invalid page' } });
    if (req.query.meetingEligible === 'true' && canManageStructure(req.user)) return res.json({ data: [], meta: { page, total: 0, limit: 20 } });
    if (req.query.search !== undefined && (typeof req.query.search !== 'string' || req.query.search.length > 100)) return res.status(400).json({ error: { message: 'Invalid search' } });
    if (req.query.search?.trim()) {
      const search = req.query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$and = [{ $or: [{ name: { $regex: search, $options: 'i' } }, { code: { $regex: search, $options: 'i' } }] }];
    }
    if (req.query.department) {
      if (!mongoose.isValidObjectId(req.query.department)) return res.status(400).json({ error: { message: 'Invalid department' } });
      filter.$and ||= [];
      filter.$and.push({ $or: [{ department: req.query.department }, { departments: req.query.department }] });
    }
    if (req.query.owner === 'me') filter.owner = req.user._id;
    else if (req.query.owner) return res.status(400).json({ error: { message: 'Invalid owner filter' } });
  }
  let query = Project.find(filter)
    .select('-attachments -notificationOutbox -updateRequests')
    .populate('department departments', 'name code manager')
    .populate('owner members viewers', 'name email role status')
    .sort({ createdAt: -1, _id: -1 });
  query = paginated ? query.skip((Number(req.query.page) - 1) * 20).limit(20) : query.limit(500);
  const [projects, total] = await Promise.all([query, paginated ? Project.countDocuments(filter) : Promise.resolve(undefined)]);
  return res.json({ data: projects, ...(paginated ? { meta: { page: Number(req.query.page), total, limit: 20 } } : {}) });
}

export async function getProject(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: { message: 'Invalid project ID' } });
  const filter = { _id: req.params.id, status: 'active' };
  if (!canManageStructure(req.user)) filter.$or = [{ owner: req.user._id }, { members: req.user._id }, { viewers: req.user._id }];
  const project = await Project.findOne(filter).select('-notificationOutbox -updateRequests').populate('department departments', 'name code').populate('owner members viewers', 'name role status');
  if (!project) return res.status(404).json({ error: { message: 'Project not found' } });
  const data = project.toObject();
  data.attachments = await signAttachmentUrls(data.attachments || []);
  return res.json({ data });
}

export async function listProjectPeople(req, res) {
  const filter = { status: 'active' };
  if (!canManageStructure(req.user)) {
    const hierarchy = await descendantIds(req.user._id);
    if (req.user.role === 'director') filter.$or = [{ _id: { $in: hierarchy } }, { role: 'director' }];
    else filter._id = { $in: hierarchy };
  }
  const people = await User.find(filter).select('name role').sort({ name: 1 }).limit(1000);
  return res.json({ data: people });
}

export async function listCollaboratorTeam(req, res) {
  if (['admin', 'superadmin'].includes(req.user.role) || !mongoose.isValidObjectId(req.params.id)) return res.status(403).json({ error: { message: 'Forbidden' } });
  const project = await Project.findOne({ _id: req.params.id, status: 'active', members: req.user._id });
  if (!project) return res.status(404).json({ error: { message: 'Project not found' } });
  const existing = new Set([project.owner, ...project.members, ...project.viewers].map(String));
  const team = (await descendantIds(req.user._id)).filter((id) => !existing.has(id) && id !== String(req.user._id));
  const people = await User.find({ _id: { $in: team }, status: 'active', role: { $nin: ['admin', 'superadmin'] } }).select('name role').sort({ name: 1 }).limit(1000);
  return res.json({ data: people });
}

export async function addCollaboratorTeam(req, res) {
  if (['admin', 'superadmin'].includes(req.user.role) || !mongoose.isValidObjectId(req.params.id)) return res.status(403).json({ error: { message: 'Forbidden' } });
  if (!req.body || Object.keys(req.body).some((key) => !['members', 'viewers'].includes(key))) return res.status(400).json({ error: { message: 'Select valid project people' } });
  const memberIds = ids(req.body.members ?? []);
  const viewerIds = ids(req.body.viewers ?? []);
  if (!memberIds || !viewerIds || (!memberIds.length && !viewerIds.length) || memberIds.length + viewerIds.length > 100 || [...memberIds, ...viewerIds].some((id) => !mongoose.isValidObjectId(id)) || memberIds.some((id) => viewerIds.includes(id))) return res.status(400).json({ error: { message: 'Select up to 100 valid, distinct collaborators or viewers' } });
  const project = await Project.findOne({ _id: req.params.id, status: 'active', members: req.user._id });
  if (!project) return res.status(404).json({ error: { message: 'Project not found' } });
  const existing = new Set([project.owner, ...project.members, ...project.viewers].map(String));
  const selected = [...memberIds, ...viewerIds];
  if (selected.some((id) => existing.has(id))) return res.status(409).json({ error: { message: 'Some selected people already have project access. Reload and try again.' } });
  if (project.members.length + memberIds.length > 100 || project.viewers.length + viewerIds.length > 100) return res.status(400).json({ error: { message: 'A project can have up to 100 collaborators and 100 viewers' } });
  const team = new Set(await descendantIds(req.user._id));
  if (selected.some((id) => id === String(req.user._id) || !team.has(id))) return res.status(403).json({ error: { message: 'Choose people from your reporting team' } });
  const users = await User.find({ _id: { $in: selected }, status: 'active', role: { $nin: ['admin', 'superadmin'] } }).select('_id').limit(100);
  if (users.length !== selected.length) return res.status(400).json({ error: { message: 'Select active people from your reporting team' } });
  project.members.push(...memberIds);
  project.viewers.push(...viewerIds);
  project.notificationOutbox ||= [];
  project.notificationOutbox.push({ recipients: projectRecipientIds(project, req.user._id), title: `Project people updated: ${project.name}`, body: `${req.user.name || 'A project collaborator'} added project people. Open the project for details.`, metadata: projectNotificationMetadata('project.people-added', project, req.user) });
  try { await project.save(); }
  catch (error) {
    if (error.name === 'VersionError') return res.status(409).json({ error: { message: 'Project changed while saving. Reload and try again.' } });
    throw error;
  }
  await recordAudit('project', project._id, 'people-added', req.user._id);
  return projectUpdateResponse(project, res);
}

export async function createProject(req, res) {
  if (canManageStructure(req.user)) return res.status(403).json({ error: { message: 'Administrators cannot create projects' } });
  const requestKey = req.get?.('Idempotency-Key');
  if (requestKey !== undefined && !/^[A-Za-z0-9_-]{16,128}$/.test(requestKey)) return res.status(400).json({ error: { message: 'Invalid idempotency key' } });
  const requestHash = requestKey ? createHash('sha256').update(JSON.stringify(req.body)).digest('hex') : undefined;
  if (requestKey) {
    const previous = await Project.findOne({ owner: req.user._id, creationRequestKey: requestKey }).select('+creationRequestHash');
    if (previous) {
      if (previous.creationRequestHash !== requestHash) return res.status(409).json({ error: { message: 'This idempotency key was used for a different request' } });
      await previous.populate(['department', 'departments', 'owner', 'members', 'viewers']);
      return res.status(200).json({ data: previous });
    }
  }
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  const description = req.body.description === undefined ? '' : req.body.description;
  const memberIds = ids(req.body.members || []);
  const viewerIds = ids(req.body.viewers || []);
  const departmentIds = ids(req.body.departments ?? (req.body.department ? [req.body.department] : []));
  const attachments = req.body.attachments === undefined ? [] : req.body.attachments;
  if (!Array.isArray(attachments) || attachments.length > 10) return res.status(400).json({ error: { message: 'Select up to 10 valid attachments' } });
  const trustedAttachments = attachments.map(trustedAttachment);
  if (trustedAttachments.some((attachment) => !attachment)) return res.status(400).json({ error: { message: 'Upload valid attachments before creating the project' } });
  if (!name || name.length > 120 || typeof description !== 'string' || description.length > 2000 || !departmentIds?.length || departmentIds.some((id) => !mongoose.isValidObjectId(id)) || !memberIds || !viewerIds || [...memberIds, ...viewerIds].some((id) => !mongoose.isValidObjectId(id))) return res.status(400).json({ error: { message: 'Enter a project name, description, departments, and valid project people' } });
  if (viewerIds.some((id) => memberIds.includes(id) || id === String(req.user._id))) return res.status(400).json({ error: { message: 'A project viewer cannot also be the owner or a collaborator' } });
  const allowed = new Set(await descendantIds(req.user._id));
  const outsideHierarchy = [...new Set([...memberIds, ...viewerIds].filter((id) => !allowed.has(id)))];
  if (outsideHierarchy.length && req.user.role === 'director') {
    const directors = await User.find({ _id: { $in: outsideHierarchy }, role: 'director', status: 'active' }).select('_id').limit(100);
    directors.forEach((director) => allowed.add(String(director._id)));
  }
  if (![...memberIds, ...viewerIds].every((id) => allowed.has(id))) return res.status(403).json({ error: { message: 'Choose eligible active project people' } });
  const [departments, members, viewers] = await Promise.all([
    Promise.all(departmentIds.map((id) => Department.findOne({ _id: id, status: 'active' }))),
    activeUsers(memberIds),
    activeUsers(viewerIds),
  ]);
  if (departments.some((department) => !department) || !members || !viewers) return res.status(400).json({ error: { message: 'Select active departments and project people' } });
  const projectId = new mongoose.Types.ObjectId();
  const event = {
    recipients: projectRecipientIds({ owner: req.user._id, members, viewers }, req.user._id),
    title: `Project created: ${name}`,
    body: `${req.user.name || 'A project owner'} created the project "${name}". Open it to view the details.`,
    metadata: projectNotificationMetadata('project.created', { _id: projectId }, req.user),
  };
  let project;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      project = await Project.create({ _id: projectId, name, description: description.trim(), code: `P-${randomInt(100000, 1000000)}`, department: departments[0]._id, departments: departments.map((department) => department._id), owner: req.user._id, members, viewers, attachments: trustedAttachments, ...(requestKey && { creationRequestKey: requestKey, creationRequestHash: requestHash }), notificationOutbox: [event] });
      break;
    } catch (error) {
      if (error.code === 11000 && error.keyPattern?.creationRequestKey && requestKey) {
        const previous = await Project.findOne({ owner: req.user._id, creationRequestKey: requestKey }).select('+creationRequestHash');
        if (!previous || previous.creationRequestHash !== requestHash) return res.status(409).json({ error: { message: 'This idempotency key was used for a different request' } });
        await previous.populate(['department', 'departments', 'owner', 'members', 'viewers']);
        return res.status(200).json({ data: previous });
      }
      if (error.code !== 11000 || !error.keyPattern?.code) throw error;
      if (attempt === 4) return res.status(503).json({ error: { message: 'Unable to generate a project code. Please try again.' } });
    }
  }
  await recordAudit('project', project._id, 'created', req.user._id);
  await project.populate(['department', 'departments', 'owner', 'members', 'viewers']);
  return res.status(201).json({ data: project });
}

export async function updateProject(req, res) {
  if (canManageStructure(req.user)) return res.status(403).json({ error: { message: 'Administrators have read-only project access' } });
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: { message: 'Invalid project ID' } });
  const project = await Project.findOne({ _id: req.params.id, owner: req.user._id, status: 'active' });
  if (!project) return res.status(404).json({ error: { message: 'Project not found' } });
  const requestKey = req.get?.('Idempotency-Key');
  if (requestKey !== undefined && !/^[A-Za-z0-9_-]{16,128}$/.test(requestKey)) return res.status(400).json({ error: { message: 'Invalid idempotency key' } });
  const requestHash = requestKey ? createHash('sha256').update(JSON.stringify(req.body)).digest('hex') : undefined;
  const previous = requestKey && (project.updateRequests || []).find((request) => request.key === requestKey);
  if (previous) {
    if (previous.hash !== requestHash) return res.status(409).json({ error: { message: 'This idempotency key was used for a different request' } });
    return projectUpdateResponse(project, res);
  }
  const allowedFields = ['name', 'description', 'departments', 'members', 'viewers', 'attachments'];
  if (!Object.keys(req.body).length || Object.keys(req.body).some((key) => !allowedFields.includes(key))) return res.status(400).json({ error: { message: 'Select valid project fields to update' } });
  if (req.body.name !== undefined && (typeof req.body.name !== 'string' || !req.body.name.trim() || req.body.name.trim().length > 120)) return res.status(400).json({ error: { message: 'Enter a valid project name' } });
  if (req.body.description !== undefined && (typeof req.body.description !== 'string' || req.body.description.length > 2000)) return res.status(400).json({ error: { message: 'Enter a valid project description' } });
  let departments;
  if (req.body.departments !== undefined) {
    const departmentIds = ids(req.body.departments);
    if (!departmentIds?.length || departmentIds.some((id) => !mongoose.isValidObjectId(id)) || !departmentIds.includes(String(project.department))) return res.status(400).json({ error: { message: 'Select valid departments including the original department' } });
    departments = await Promise.all(departmentIds.map((id) => Department.findOne({ _id: id, status: 'active' })));
    if (departments.some((department) => !department)) return res.status(400).json({ error: { message: 'Select active departments' } });
  }
  let attachments;
  if (req.body.attachments !== undefined) {
    if (!Array.isArray(req.body.attachments) || req.body.attachments.length > 10) return res.status(400).json({ error: { message: 'Select up to 10 valid attachments' } });
    const existing = new Map((project.attachments || []).map((file) => [file.key, file]));
    attachments = req.body.attachments.map((file) => existing.get(file?.key) || trustedAttachment(file));
    if (attachments.some((file) => !file) || new Set(attachments.map((file) => file.key)).size !== attachments.length) return res.status(400).json({ error: { message: 'Upload valid, unique attachments before saving' } });
  }
  let members;
  let viewers;
  if (req.body.members !== undefined || req.body.viewers !== undefined) {
    const memberIds = ids(req.body.members ?? project.members.map(String));
    const viewerIds = ids(req.body.viewers ?? project.viewers.map(String));
    if (!memberIds || !viewerIds || [...memberIds, ...viewerIds].some((id) => !mongoose.isValidObjectId(id))) return res.status(400).json({ error: { message: 'Select valid project people' } });
    if (viewerIds.some((id) => memberIds.includes(id) || id === String(req.user._id))) return res.status(400).json({ error: { message: 'A project viewer cannot also be the owner or a collaborator' } });
    const allowed = new Set(await descendantIds(req.user._id));
    const existingMembers = new Set(project.members.map(String));
    const existingViewers = new Set(project.viewers.map(String));
    const addedIds = [...memberIds.filter((id) => !existingMembers.has(id)), ...viewerIds.filter((id) => !existingViewers.has(id))];
    const outsideHierarchy = [...new Set(addedIds.filter((id) => !allowed.has(id)))];
    if (outsideHierarchy.length && req.user.role === 'director') {
      const directors = await User.find({ _id: { $in: outsideHierarchy }, role: 'director', status: 'active' }).select('_id').limit(100);
      directors.forEach((director) => allowed.add(String(director._id)));
    }
    if (!addedIds.every((id) => allowed.has(id))) return res.status(403).json({ error: { message: 'Choose eligible active project people' } });
    [members, viewers] = await Promise.all([activeUsers(memberIds), activeUsers(viewerIds)]);
    if (!members || !viewers) return res.status(400).json({ error: { message: 'Select active project people' } });
  }
  if (req.body.name !== undefined) project.name = req.body.name.trim();
  if (req.body.description !== undefined) project.description = req.body.description.trim();
  if (departments) project.departments = departments.map((department) => department._id);
  if (members) project.members = members;
  if (viewers) project.viewers = viewers;
  if (attachments) project.attachments = attachments;
  project.notificationOutbox ||= [];
  project.notificationOutbox.push({
    recipients: projectRecipientIds(project, req.user._id),
    title: `Project updated: ${project.name}`,
    body: `${req.user.name || 'The project owner'} updated "${project.name}". Open the project to view the latest details.`,
    metadata: projectNotificationMetadata('project.updated', project, req.user),
  });
  if (requestKey) {
    project.updateRequests ||= [];
    project.updateRequests.push({ key: requestKey, hash: requestHash });
  }
  try {
    await project.save();
  } catch (error) {
    if (error.name !== 'VersionError') throw error;
    const current = await Project.findOne({ _id: req.params.id, owner: req.user._id, status: 'active' });
    const applied = requestKey && (current?.updateRequests || []).find((request) => request.key === requestKey);
    if (applied?.hash === requestHash) return projectUpdateResponse(current, res);
    return res.status(409).json({ error: { message: 'Project changed while saving. Reload and try again.' } });
  }
  await recordAudit('project', project._id, 'updated', req.user._id);
  return projectUpdateResponse(project, res);
}

async function projectUpdateResponse(project, res) {
  await project.populate(['department', 'departments', 'owner', 'members', 'viewers']);
  const data = project.toObject();
  delete data.notificationOutbox;
  delete data.updateRequests;
  data.attachments = await signAttachmentUrls(data.attachments || []);
  return res.json({ data });
}

export async function listMilestones(req, res) {
  if (req.query.project && !mongoose.isValidObjectId(req.query.project)) return res.status(400).json({ error: { message: 'Invalid project ID' } });
  const projectFilter = req.query.project ? { _id: req.query.project } : {};
  const projectScope = canManageStructure(req.user) ? {} : { $or: [{ owner: req.user._id }, { members: req.user._id }, { viewers: req.user._id }] };
  const projects = await Project.find({ status: 'active', ...projectFilter, ...projectScope }).select('_id').limit(500);
  const milestones = await Milestone.find({ project: { $in: projects.map((project) => project._id) }, status: { $in: ['planned', 'active', 'review', 'completed'] } })
    .populate('project', 'name code department')
    .sort({ createdAt: -1, _id: -1 })
    .limit(500);
  return res.json({ data: milestones });
}

export async function listDelayedMilestones(req, res) {
  const page = Number(req.query.page ?? 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000) return res.status(400).json({ error: { message: 'Invalid page' } });
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const actorId = new mongoose.Types.ObjectId(req.user._id);
  const projectMatch = { 'project.status': 'active' };
  if (!canManageStructure(req.user)) projectMatch.$or = [{ 'project.owner': actorId }, { 'project.members': actorId }, { 'project.viewers': actorId }];
  const [result] = await Milestone.aggregate([
    { $match: { status: { $in: ['planned', 'active', 'review'] }, dueDate: { $type: 'date', $lt: today } } },
    { $lookup: { from: Project.collection.name, localField: 'project', foreignField: '_id', as: 'project' } },
    { $unwind: '$project' },
    { $match: projectMatch },
    { $sort: { dueDate: 1, _id: 1 } },
    { $facet: { items: [{ $skip: (page - 1) * 6 }, { $limit: 6 }, { $project: { name: 1, dueDate: 1, status: 1, 'project._id': 1, 'project.name': 1, 'project.code': 1 } }], total: [{ $count: 'count' }] } },
  ]);
  return res.json({ data: result.items, meta: { page, limit: 6, total: result.total[0]?.count || 0 } });
}

export async function createMilestone(req, res) {
  if (canManageStructure(req.user)) return res.status(403).json({ error: { message: 'Administrators cannot create milestones' } });
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  if (!name || name.length > 120 || !mongoose.isValidObjectId(req.body.project)) return res.status(400).json({ error: { message: 'Milestone name and a valid project are required' } });
  if (req.body.status && !['planned', 'active'].includes(req.body.status)) return res.status(400).json({ error: { message: 'Invalid milestone status' } });
  const filter = { _id: req.body.project, status: 'active' };
  if (!canManageStructure(req.user)) filter.$or = [{ owner: req.user._id }, { members: req.user._id }];
  const project = await Project.findOne(filter);
  if (!project) return res.status(400).json({ error: { message: 'Select an active project' } });
  const dueDate = req.body.dueDate ? new Date(req.body.dueDate) : undefined;
  if (dueDate && Number.isNaN(dueDate.getTime())) return res.status(400).json({ error: { message: 'Select a valid milestone deadline' } });
  const milestoneId = new mongoose.Types.ObjectId();
  const milestone = await Milestone.create({ _id: milestoneId, name, project: project._id, dueDate, status: req.body.status || 'planned', notificationOutbox: [{
    recipients: projectRecipientIds(project, req.user._id),
    title: `Milestone added: ${name}`,
    body: `${req.user.name || 'A project member'} added the milestone "${name}" to "${project.name}". Open the project to view the details.`,
    metadata: projectNotificationMetadata('milestone.created', project, req.user, { milestoneId }),
  }] });
  await recordAudit('milestone', milestone._id, 'created', req.user._id);
  await milestone.populate('project', 'name code department');
  return res.status(201).json({ data: milestone });
}

export async function submitMilestone(req, res) {
  if (canManageStructure(req.user)) return res.status(403).json({ error: { message: 'Administrators have read-only milestone access' } });
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: { message: 'Invalid milestone ID' } });
  const milestone = await Milestone.findById(req.params.id);
  if (!milestone) return res.status(404).json({ error: { message: 'Milestone not found' } });
  const project = await Project.findOne({ _id: milestone.project, status: 'active', $or: [{ owner: req.user._id }, { members: req.user._id }] });
  if (!project) return res.status(404).json({ error: { message: 'Milestone not found' } });
  if (!(await hasEligibleMilestoneApprover(project, req.user._id))) return res.status(409).json({ error: { message: 'An active project owner or collaborator must be available to review this milestone before submitting it' } });
  const event = { recipients: projectRecipientIds(project, req.user._id), title: `Milestone submitted: ${milestone.name}`, body: `"${milestone.name}" in "${project.name}" is awaiting review.`, metadata: projectNotificationMetadata('milestone.review', project, req.user, { milestoneId: milestone._id }) };
  const updated = await Milestone.findOneAndUpdate({ _id: milestone._id, status: { $in: ['planned', 'active'] } }, { $set: { status: 'review', submittedBy: req.user._id, submittedAt: new Date(), reviewVersion: new mongoose.Types.ObjectId() }, $push: { notificationOutbox: event } }, { returnDocument: 'after' });
  if (!updated) return res.status(409).json({ error: { message: 'Milestone is already submitted or completed' } });
  await recordAudit('milestone', updated._id, 'submitted-for-review', req.user._id);
  await updated.populate('project', 'name code department');
  return res.json({ data: updated });
}

export async function approveMilestone(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: { message: 'Invalid milestone ID' } });
  const milestone = await Milestone.findById(req.params.id);
  if (!milestone) return res.status(404).json({ error: { message: 'Milestone not found' } });
  const project = await Project.findOne({ _id: milestone.project, status: 'active', $or: [{ owner: req.user._id }, { members: req.user._id }] });
  if (!project || canManageStructure(req.user)) return res.status(403).json({ error: { message: 'Only project owners or collaborators can approve milestones' } });
  if (String(milestone.submittedBy) === String(req.user._id) || !(await User.exists({ _id: req.user._id, status: 'active' }))) return res.status(403).json({ error: { message: 'Only another active project owner or collaborator can approve this milestone' } });
  const event = { recipients: projectRecipientIds(project, req.user._id), title: `Milestone completed: ${milestone.name}`, body: `"${milestone.name}" in "${project.name}" was approved and completed.`, metadata: projectNotificationMetadata('milestone.completed', project, req.user, { milestoneId: milestone._id }) };
  const updated = await Milestone.findOneAndUpdate({ _id: milestone._id, status: 'review', reviewVersion: milestone.reviewVersion || null }, { $set: { status: 'completed', approvedBy: req.user._id, approvedAt: new Date() }, $push: { notificationOutbox: event } }, { returnDocument: 'after' });
  if (!updated) return res.status(409).json({ error: { message: 'Milestone review has changed. Refresh and try again.' } });
  await recordAudit('milestone', updated._id, 'approved', req.user._id);
  await updated.populate('project', 'name code department');
  return res.json({ data: updated });
}

export async function declineMilestone(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: { message: 'Invalid milestone ID' } });
  const comment = typeof req.body?.comment === 'string' ? req.body.comment.trim() : '';
  if (!comment || comment.length > 2000) return res.status(400).json({ error: { message: 'Enter a correction note of up to 2,000 characters' } });
  const milestone = await Milestone.findById(req.params.id);
  if (!milestone) return res.status(404).json({ error: { message: 'Milestone not found' } });
  const project = await Project.findOne({ _id: milestone.project, status: 'active', $or: [{ owner: req.user._id }, { members: req.user._id }] });
  if (!project || canManageStructure(req.user)) return res.status(403).json({ error: { message: 'Only project owners or collaborators can decline milestones' } });
  if (String(milestone.submittedBy) === String(req.user._id) || !(await User.exists({ _id: req.user._id, status: 'active' }))) return res.status(403).json({ error: { message: 'Only another active project owner or collaborator can decline this milestone' } });
  const event = { recipients: projectRecipientIds(project, req.user._id), title: `Milestone returned: ${milestone.name}`, body: `"${milestone.name}" in "${project.name}" was returned for correction.`, metadata: projectNotificationMetadata('milestone.declined', project, req.user, { milestoneId: milestone._id }) };
  const updated = await Milestone.findOneAndUpdate(
    { _id: milestone._id, status: 'review', reviewVersion: milestone.reviewVersion || null },
    { $set: { status: 'active' }, $push: { reviewRejections: { comment, rejectedBy: req.user._id }, notificationOutbox: event } },
    { returnDocument: 'after' },
  );
  if (!updated) return res.status(409).json({ error: { message: 'Milestone review has changed. Refresh and try again.' } });
  await recordAudit('milestone', updated._id, 'declined', req.user._id, comment);
  await updated.populate('project', 'name code department');
  return res.json({ data: updated });
}
