import { Department } from '../models/department.model.js';
import { Milestone } from '../models/milestone.model.js';
import { Project } from '../models/project.model.js';
import { User } from '../models/user.model.js';

const ADMIN_ROLES = ['superadmin'];
const STRUCTURE_ROLES = ['superadmin', 'admin', 'director', 'manager', 'team-lead'];

function canManageStructure(user) {
  return ADMIN_ROLES.includes(user.role);
}

function canReadStructure(user) {
  return STRUCTURE_ROLES.includes(user.role);
}

function ids(value) {
  if (!Array.isArray(value)) return null;
  return [...new Set(value.map((id) => String(id || '').trim()).filter(Boolean))].slice(0, 100);
}

async function activeUsers(value) {
  const userIds = ids(value);
  if (userIds === null) return null;
  const users = await User.find({ _id: { $in: userIds }, status: 'active' }).select('_id').limit(100);
  return users.length === userIds.length ? users.map((user) => user._id) : null;
}

export async function listDepartments(req, res) {
  if (!canReadStructure(req.user)) return res.status(403).json({ error: { message: 'Forbidden' } });
  const departments = await Department.find({ status: 'active' }).populate('manager', 'name email role status').sort({ name: 1 }).limit(200);
  return res.json({ data: departments });
}

export async function createDepartment(req, res) {
  if (!canManageStructure(req.user)) return res.status(403).json({ error: { message: 'Forbidden' } });
  const name = String(req.body.name || '').trim();
  const code = String(req.body.code || '').trim();
  if (!name || !code || !req.body.manager) return res.status(400).json({ error: { message: 'Name, code, and department manager are required' } });
  const manager = await User.findOne({ _id: req.body.manager, status: 'active', role: { $in: ['director', 'manager'] } });
  if (!manager) return res.status(400).json({ error: { message: 'Select an active director or manager' } });
  const department = await Department.create({ name, code, manager: manager._id });
  await department.populate('manager', 'name email role status');
  return res.status(201).json({ data: department });
}

export async function listProjects(req, res) {
  if (!canReadStructure(req.user)) return res.status(403).json({ error: { message: 'Forbidden' } });
  const filter = { status: 'active' };
  if (!canManageStructure(req.user)) filter.$or = [{ owner: req.user._id }, { members: req.user._id }];
  const projects = await Project.find(filter)
    .populate('department', 'name code manager')
    .populate('owner members', 'name email role status')
    .sort({ name: 1 })
    .limit(500);
  return res.json({ data: projects });
}

export async function createProject(req, res) {
  if (!canManageStructure(req.user)) return res.status(403).json({ error: { message: 'Forbidden' } });
  const name = String(req.body.name || '').trim();
  const code = String(req.body.code || '').trim();
  if (!name || !code || !req.body.department || !req.body.owner) return res.status(400).json({ error: { message: 'Name, code, department, and project owner are required' } });
  const [department, owner, members] = await Promise.all([
    Department.findOne({ _id: req.body.department, status: 'active' }),
    User.findOne({ _id: req.body.owner, status: 'active' }),
    activeUsers(req.body.members || []),
  ]);
  if (!department || !owner || !members) return res.status(400).json({ error: { message: 'Select an active department, owner, and project members' } });
  const project = await Project.create({ name, code, department: department._id, owner: owner._id, members });
  await project.populate(['department', 'owner', 'members']);
  return res.status(201).json({ data: project });
}

export async function listMilestones(req, res) {
  if (!canReadStructure(req.user)) return res.status(403).json({ error: { message: 'Forbidden' } });
  const projectFilter = req.query.project ? { project: req.query.project } : {};
  const projectScope = canManageStructure(req.user) ? {} : { $or: [{ owner: req.user._id }, { members: req.user._id }] };
  const projects = await Project.find({ status: 'active', ...projectFilter, ...projectScope }).select('_id').limit(500);
  const milestones = await Milestone.find({ project: { $in: projects.map((project) => project._id) }, status: { $in: ['planned', 'active', 'completed'] } })
    .populate('project', 'name code department')
    .sort({ dueDate: 1, name: 1 })
    .limit(500);
  return res.json({ data: milestones });
}

export async function createMilestone(req, res) {
  if (!canManageStructure(req.user)) return res.status(403).json({ error: { message: 'Forbidden' } });
  const name = String(req.body.name || '').trim();
  if (!name || !req.body.project) return res.status(400).json({ error: { message: 'Milestone name and project are required' } });
  const project = await Project.findOne({ _id: req.body.project, status: 'active' });
  if (!project) return res.status(400).json({ error: { message: 'Select an active project' } });
  const dueDate = req.body.dueDate ? new Date(req.body.dueDate) : undefined;
  if (dueDate && Number.isNaN(dueDate.getTime())) return res.status(400).json({ error: { message: 'Select a valid milestone deadline' } });
  const milestone = await Milestone.create({ name, project: project._id, dueDate, status: req.body.status || 'planned' });
  await milestone.populate('project', 'name code department');
  return res.status(201).json({ data: milestone });
}
