import { Department } from '../models/department.model.js';
import { Milestone } from '../models/milestone.model.js';
import { Project } from '../models/project.model.js';
import { User } from '../models/user.model.js';
import mongoose from 'mongoose';
import { randomInt } from 'node:crypto';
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

async function activeUsers(value) {
  const userIds = ids(value);
  if (userIds === null) return null;
  const users = await User.find({ _id: { $in: userIds }, status: 'active' }).select('_id').limit(100);
  return users.length === userIds.length ? users.map((user) => user._id) : null;
}

export async function listDepartments(req, res) {
  const departments = await Department.find({ status: 'active' }).populate('manager', 'name role status').sort({ name: 1 }).limit(200);
  return res.json({ data: departments });
}

export async function createDepartment(req, res) {
  if (!canManageStructure(req.user)) return res.status(403).json({ error: { message: 'Forbidden' } });
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  const code = typeof req.body.code === 'string' ? req.body.code.trim().toUpperCase() : '';
  if (!name || name.length > 120 || !/^[A-Z0-9][A-Z0-9_-]{1,29}$/.test(code) || (req.body.manager && !mongoose.isValidObjectId(req.body.manager))) return res.status(400).json({ error: { message: 'Enter a department name, valid code, and optional manager' } });
  const manager = req.body.manager ? await User.findOne({ _id: req.body.manager, status: 'active', role: { $in: ['director', 'manager'] } }) : null;
  if (req.body.manager && !manager) return res.status(400).json({ error: { message: 'Select an active director or manager' } });
  let department;
  try { department = await Department.create({ name, code, ...(manager && { manager: manager._id }) }); }
  catch (error) { if (error.code === 11000) return res.status(409).json({ error: { message: 'A department with this name or code already exists' } }); throw error; }
  await recordAudit('department', department._id, 'created', req.user._id);
  await department.populate('manager', 'name email role status');
  return res.status(201).json({ data: department });
}

export async function listProjects(req, res) {
  const filter = { status: 'active' };
  if (!canManageStructure(req.user)) filter.$or = [{ owner: req.user._id }, { members: req.user._id }, { viewers: req.user._id }];
  const paginated = req.query.page !== undefined;
  if (paginated) {
    const page = Number(req.query.page);
    if (!Number.isSafeInteger(page) || page < 1 || page > 100000) return res.status(400).json({ error: { message: 'Invalid page' } });
    if (req.query.search !== undefined && (typeof req.query.search !== 'string' || req.query.search.length > 100)) return res.status(400).json({ error: { message: 'Invalid search' } });
    if (req.query.search?.trim()) {
      const search = req.query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$and = [{ $or: [{ name: { $regex: search, $options: 'i' } }, { code: { $regex: search, $options: 'i' } }] }];
    }
    if (req.query.department) {
      if (!mongoose.isValidObjectId(req.query.department)) return res.status(400).json({ error: { message: 'Invalid department' } });
      filter.department = req.query.department;
    }
    if (req.query.owner === 'me') filter.owner = req.user._id;
    else if (req.query.owner) return res.status(400).json({ error: { message: 'Invalid owner filter' } });
  }
  let query = Project.find(filter)
    .select('-attachments')
    .populate('department', 'name code manager')
    .populate('owner members viewers', 'name email role status')
    .sort({ name: 1, _id: 1 });
  query = paginated ? query.skip((Number(req.query.page) - 1) * 20).limit(20) : query.limit(500);
  const [projects, total] = await Promise.all([query, paginated ? Project.countDocuments(filter) : Promise.resolve(undefined)]);
  return res.json({ data: projects, ...(paginated ? { meta: { page: Number(req.query.page), total, limit: 20 } } : {}) });
}

export async function getProject(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: { message: 'Invalid project ID' } });
  const filter = { _id: req.params.id, status: 'active' };
  if (!canManageStructure(req.user)) filter.$or = [{ owner: req.user._id }, { members: req.user._id }, { viewers: req.user._id }];
  const project = await Project.findOne(filter).populate('department', 'name code').populate('owner members viewers', 'name role status');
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

export async function createProject(req, res) {
  if (canManageStructure(req.user)) return res.status(403).json({ error: { message: 'Administrators cannot create projects' } });
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  const description = req.body.description === undefined ? '' : req.body.description;
  const memberIds = ids(req.body.members || []);
  const viewerIds = ids(req.body.viewers || []);
  const attachments = req.body.attachments === undefined ? [] : req.body.attachments;
  if (!Array.isArray(attachments) || attachments.length > 10) return res.status(400).json({ error: { message: 'Select up to 10 valid attachments' } });
  const trustedAttachments = attachments.map(trustedAttachment);
  if (trustedAttachments.some((attachment) => !attachment)) return res.status(400).json({ error: { message: 'Upload valid attachments before creating the project' } });
  if (!name || name.length > 120 || typeof description !== 'string' || description.length > 2000 || !mongoose.isValidObjectId(req.body.department) || !memberIds || !viewerIds || [...memberIds, ...viewerIds].some((id) => !mongoose.isValidObjectId(id))) return res.status(400).json({ error: { message: 'Enter a project name, description, department, and valid project people' } });
  if (viewerIds.some((id) => memberIds.includes(id) || id === String(req.user._id))) return res.status(400).json({ error: { message: 'A project viewer cannot also be the owner or a collaborator' } });
  const allowed = new Set(await descendantIds(req.user._id));
  const outsideHierarchy = [...new Set([...memberIds, ...viewerIds].filter((id) => !allowed.has(id)))];
  if (outsideHierarchy.length && req.user.role === 'director') {
    const directors = await User.find({ _id: { $in: outsideHierarchy }, role: 'director', status: 'active' }).select('_id').limit(100);
    directors.forEach((director) => allowed.add(String(director._id)));
  }
  if (![...memberIds, ...viewerIds].every((id) => allowed.has(id))) return res.status(403).json({ error: { message: 'Choose eligible active project people' } });
  const [department, members, viewers] = await Promise.all([
    Department.findOne({ _id: req.body.department, status: 'active' }),
    activeUsers(memberIds),
    activeUsers(viewerIds),
  ]);
  if (!department || !members || !viewers) return res.status(400).json({ error: { message: 'Select an active department and project people' } });
  let project;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      project = await Project.create({ name, description: description.trim(), code: `P-${randomInt(100000, 1000000)}`, department: department._id, owner: req.user._id, members, viewers, attachments: trustedAttachments });
      break;
    } catch (error) {
      if (error.code !== 11000 || !error.keyPattern?.code) throw error;
      if (attempt === 4) return res.status(503).json({ error: { message: 'Unable to generate a project code. Please try again.' } });
    }
  }
  await recordAudit('project', project._id, 'created', req.user._id);
  await project.populate(['department', 'owner', 'members', 'viewers']);
  return res.status(201).json({ data: project });
}

export async function updateProject(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: { message: 'Invalid project ID' } });
  const project = await Project.findOne({ _id: req.params.id, owner: req.user._id, status: 'active' });
  if (!project) return res.status(404).json({ error: { message: 'Project not found' } });
  const allowedFields = ['name', 'description', 'members', 'viewers', 'attachments'];
  if (!Object.keys(req.body).length || Object.keys(req.body).some((key) => !allowedFields.includes(key))) return res.status(400).json({ error: { message: 'Select valid project fields to update' } });
  if (req.body.name !== undefined && (typeof req.body.name !== 'string' || !req.body.name.trim() || req.body.name.trim().length > 120)) return res.status(400).json({ error: { message: 'Enter a valid project name' } });
  if (req.body.description !== undefined && (typeof req.body.description !== 'string' || req.body.description.length > 2000)) return res.status(400).json({ error: { message: 'Enter a valid project description' } });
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
    const outsideHierarchy = [...new Set([...memberIds, ...viewerIds].filter((id) => !allowed.has(id)))];
    if (outsideHierarchy.length && req.user.role === 'director') {
      const directors = await User.find({ _id: { $in: outsideHierarchy }, role: 'director', status: 'active' }).select('_id').limit(100);
      directors.forEach((director) => allowed.add(String(director._id)));
    }
    if (![...memberIds, ...viewerIds].every((id) => allowed.has(id))) return res.status(403).json({ error: { message: 'Choose eligible active project people' } });
    [members, viewers] = await Promise.all([activeUsers(memberIds), activeUsers(viewerIds)]);
    if (!members || !viewers) return res.status(400).json({ error: { message: 'Select active project people' } });
  }
  if (req.body.name !== undefined) project.name = req.body.name.trim();
  if (req.body.description !== undefined) project.description = req.body.description.trim();
  if (members) project.members = members;
  if (viewers) project.viewers = viewers;
  if (attachments) project.attachments = attachments;
  await project.save();
  await recordAudit('project', project._id, 'updated', req.user._id);
  await project.populate(['department', 'owner', 'members', 'viewers']);
  const data = project.toObject();
  data.attachments = await signAttachmentUrls(data.attachments || []);
  return res.json({ data });
}

export async function listMilestones(req, res) {
  if (req.query.project && !mongoose.isValidObjectId(req.query.project)) return res.status(400).json({ error: { message: 'Invalid project ID' } });
  const projectFilter = req.query.project ? { _id: req.query.project } : {};
  const projectScope = canManageStructure(req.user) ? {} : { $or: [{ owner: req.user._id }, { members: req.user._id }, { viewers: req.user._id }] };
  const projects = await Project.find({ status: 'active', ...projectFilter, ...projectScope }).select('_id').limit(500);
  const milestones = await Milestone.find({ project: { $in: projects.map((project) => project._id) }, status: { $in: ['planned', 'active', 'completed'] } })
    .populate('project', 'name code department')
    .sort({ dueDate: 1, name: 1 })
    .limit(500);
  return res.json({ data: milestones });
}

export async function createMilestone(req, res) {
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  if (!name || name.length > 120 || !mongoose.isValidObjectId(req.body.project)) return res.status(400).json({ error: { message: 'Milestone name and a valid project are required' } });
  if (req.body.status && !['planned', 'active', 'completed'].includes(req.body.status)) return res.status(400).json({ error: { message: 'Invalid milestone status' } });
  const filter = { _id: req.body.project, status: 'active' };
  if (!canManageStructure(req.user)) filter.$or = [{ owner: req.user._id }, { members: req.user._id }];
  const project = await Project.findOne(filter);
  if (!project) return res.status(400).json({ error: { message: 'Select an active project' } });
  const dueDate = req.body.dueDate ? new Date(req.body.dueDate) : undefined;
  if (dueDate && Number.isNaN(dueDate.getTime())) return res.status(400).json({ error: { message: 'Select a valid milestone deadline' } });
  const milestone = await Milestone.create({ name, project: project._id, dueDate, status: req.body.status || 'planned' });
  await recordAudit('milestone', milestone._id, 'created', req.user._id);
  await milestone.populate('project', 'name code department');
  return res.status(201).json({ data: milestone });
}
