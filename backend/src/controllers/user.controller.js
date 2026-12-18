import { User } from '../models/user.model.js';
import { Department } from '../models/department.model.js';
import { descendantIds } from '../services/hierarchy.service.js';
import { hashPassword } from '../services/password.service.js';
import { notifyUsers, queueWelcomeEmail } from '../services/notification.service.js';
import { randomBytes, randomUUID } from 'node:crypto';
import { env } from '../config/env.js';
import { Role } from '../models/role.model.js';
import { recordAudit } from '../services/audit.service.js';
import mongoose from 'mongoose';
import { PasswordResetOtp } from '../models/password-reset-otp.model.js';
import { revokeAllSessions } from '../services/auth-session.service.js';
import { normalizePhone } from '../services/phone.service.js';
import { bulkUsersValidation, firstValidationError } from '../validators/user.validation.js';

const PRIVILEGED_ROLES = ['admin'];
const LEADERSHIP_ROLES = ['director', 'manager', 'team-lead'];
const USER_UPDATE_FIELDS = ['name', 'email', 'phone', 'designation', 'role', 'status', 'manager', 'additionalDirectors', 'reportingTo', 'timezone', 'department'];
const MAX_MANAGER_TEAM_SIZE = 20;

function stripPassword(body) {
  const { password, passwordHash, ...user } = body;
  return user;
}

function allowedUserUpdate(body) {
  return USER_UPDATE_FIELDS.reduce((update, field) => {
    if (body[field] !== undefined) update[field] = body[field];
    return update;
  }, {});
}

async function roleLimitError(role, currentUserId) {
  if (!PRIVILEGED_ROLES.includes(role)) return '';

  const filter = { role };
  if (currentUserId) filter._id = { $ne: currentUserId };

  return (await User.exists(filter)) ? `Only one ${role} is allowed` : '';
}

function directorManagerFilter(directorId) {
  return { role: 'manager', $or: [{ manager: directorId }, { additionalDirectors: directorId }] };
}

function cleanAdditionalDirectors(value, primaryDirectorId) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) return null;
  return [...new Set(value.map((id) => String(id || '').trim()).filter(Boolean))]
    .filter((id) => id !== String(primaryDirectorId || ''));
}

function cleanReportingTo(value, userId) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) return null;
  return [...new Set(value.map((id) => String(id || '').trim()).filter(Boolean))].filter((id) => id !== String(userId || ''));
}

async function reportingToError(reportingTo, userId) {
  if (reportingTo === undefined) return '';
  if (reportingTo === null) return 'Reporting relationships must be a list';
  if (reportingTo.length > 10) return 'A user can report to at most 10 people';
  const parents = await User.find({ _id: { $in: reportingTo }, status: 'active' }).select('_id').limit(10);
  if (parents.length !== reportingTo.length) return 'Select active users for reporting relationships';
  if (!userId) return '';
  const descendants = new Set(await descendantIds(userId));
  return reportingTo.some((id) => descendants.has(String(id))) ? 'A user cannot report to a descendant' : '';
}

async function additionalDirectorError(directorIds, role) {
  if (directorIds === undefined) return '';
  if (!directorIds) return 'Additional directors must be a list';
  if (role !== 'manager' && directorIds.length) return 'Only managers can have additional directors';
  if (!directorIds.length) return '';

  const directors = await User.find({ _id: { $in: directorIds }, role: 'director', status: 'active' }).select('_id');
  return directors.length === directorIds.length ? '' : 'Select active director accounts only';
}

async function managerScopeError(actor, role, managerId, additionalDirectors = []) {
  if (actor?.role === 'director') {
    if (PRIVILEGED_ROLES.includes(role) || role === 'superadmin' || role === 'director') return 'Directors can manage only their managers and team members';
    if (role === 'manager') {
      return String(managerId) === String(actor._id) || additionalDirectors.includes(String(actor._id)) ? '' : 'Managers must report to their director';
    }
    if (role === 'team-lead') {
      const manager = await User.findOne({ _id: managerId, ...directorManagerFilter(actor._id) });
      return manager ? '' : 'Select a manager from your team';
    }

    const teamLead = await User.findOne({ _id: managerId, role: 'team-lead' }).select('manager');
    if (!teamLead) return 'Select a team lead from one of your managers';
    const manager = await User.findOne({ _id: teamLead.manager, ...directorManagerFilter(actor._id) });
    return manager ? '' : 'Select a team lead from one of your managers';
  }

  if (actor?.role !== 'manager') return '';
  if (PRIVILEGED_ROLES.includes(role) || role === 'superadmin' || role === 'manager') return 'Managers can manage only their team leads and team members';
  if (role === 'team-lead') return String(managerId) === String(actor._id) ? '' : 'Team leads must report to their manager';
  if (!managerId) return 'Team members must be assigned to one of your team leads';

  const teamLead = await User.findOne({ _id: managerId, manager: actor._id, role: 'team-lead' });
  return teamLead ? '' : 'Select a team lead from your team';
}

async function managerAssignmentError(managerId, role, currentUserId) {
  if (!managerId) {
    if (role === 'manager') return 'Managers must report to a director';
    return role === 'team-lead' ? 'Team leads must report to a manager' : '';
  }

  if (role === 'director' || PRIVILEGED_ROLES.includes(role)) {
    return 'Directors and administrators cannot report to another user';
  }

  if (currentUserId && String(managerId) === String(currentUserId)) {
    return 'A user cannot be their own manager';
  }

  const reportingRole = role === 'manager' ? 'director' : role === 'team-lead' ? 'manager' : 'team-lead';
  const manager = await User.findOne({ _id: managerId, role: reportingRole, status: 'active' });
  if (!manager) return `Select an active ${reportingRole === 'team-lead' ? 'team lead' : reportingRole}`;

  const filter = { manager: manager._id };
  if (currentUserId) filter._id = { $ne: currentUserId };

  // ponytail: count-then-write can briefly exceed 20 under concurrent requests; use a transaction if concurrent bulk imports are added.
  if (await User.countDocuments(filter) >= MAX_MANAGER_TEAM_SIZE) {
    return `A ${reportingRole === 'team-lead' ? 'team lead' : reportingRole} can have at most ${MAX_MANAGER_TEAM_SIZE} direct reports`;
  }

  return '';
}

async function managerCanChange(currentUser, update) {
  if (!LEADERSHIP_ROLES.includes(currentUser.role) || (update.role === undefined && update.status === undefined)) return '';
  if ((update.role === undefined || update.role === currentUser.role) && (update.status === undefined || update.status === 'active')) return '';

  const teamSize = await User.countDocuments({ manager: currentUser._id });
  return teamSize ? `Reassign ${teamSize} direct report${teamSize === 1 ? '' : 's'} before changing this ${currentUser.role === 'team-lead' ? 'team lead' : currentUser.role}` : '';
}

export async function createUser(req, res) {
  const requestedRole = typeof req.body.role === 'string' ? req.body.role.trim().toLowerCase() : req.body.role;
  if (req.user && !['admin', 'superadmin'].includes(req.user.role)) {
    return res.status(403).json({ error: { message: 'Only administrators can create users' } });
  }

  if (requestedRole === 'superadmin') {
    return res.status(400).json({ error: { message: 'This role is no longer available' } });
  }
  if (req.user && requestedRole === 'admin' && req.user.role !== 'superadmin') {
    return res.status(400).json({ error: { message: 'Only one admin is allowed' } });
  }
  if (req.user && (typeof requestedRole !== 'string' || !/^[a-z][a-z0-9-]{1,39}$/.test(requestedRole) || !(await Role.exists({ name: requestedRole })))) return res.status(400).json({ error: { message: 'Select a valid account type' } });

  if (!String(req.body.phone || '').trim()) {
    return res.status(400).json({ error: { message: 'Mobile number is required' } });
  }


  const roleError = await roleLimitError(requestedRole);
  if (roleError) {
    return res.status(400).json({ error: { message: roleError } });
  }

  const userData = allowedUserUpdate(stripPassword(req.body));
  if (requestedRole === 'director' && userData.department != null) return res.status(400).json({ error: { message: 'Directors cannot belong to a department' } });
  if (userData.department !== undefined && userData.department !== null) {
    if (!['admin', 'superadmin'].includes(req.user?.role)) return res.status(403).json({ error: { message: 'Only administrators can assign departments' } });
    if (typeof userData.department !== 'string' || !mongoose.isValidObjectId(userData.department) || !(await Department.exists({ _id: userData.department, status: 'active' }))) return res.status(400).json({ error: { message: 'Select an active department' } });
  }
  if (requestedRole !== undefined) userData.role = requestedRole;
  const role = userData.role || 'sales';
  const suppliedReportingTo = userData.reportingTo !== undefined;
  if (suppliedReportingTo && !['admin', 'superadmin'].includes(req.user?.role)) {
    return res.status(403).json({ error: { message: 'Only administrators can configure reporting relationships' } });
  }

  if (!String(userData.manager || '').trim()) delete userData.manager;
  const additionalDirectors = cleanAdditionalDirectors(userData.additionalDirectors, userData.manager);
  if (userData.additionalDirectors !== undefined) userData.additionalDirectors = additionalDirectors;
  if (userData.additionalDirectors === null) {
    return res.status(400).json({ error: { message: 'Additional directors must be a list' } });
  }
  const reportingTo = cleanReportingTo(userData.reportingTo, undefined);
  if (reportingTo === null) return res.status(400).json({ error: { message: 'Reporting relationships must be a list' } });
  if (suppliedReportingTo) userData.reportingTo = reportingTo;
  if (!suppliedReportingTo && userData.manager) userData.reportingTo = [...new Set([userData.manager, ...(userData.additionalDirectors || [])])];
  const initialReports = new Set([userData.manager, ...(userData.additionalDirectors || []), ...(userData.reportingTo || [])].filter(Boolean).map(String));
  if (role === 'director' && initialReports.size) return res.status(400).json({ error: { message: 'Directors cannot report to another person' } });
  if (initialReports.size > 1) return res.status(400).json({ error: { message: 'A user can report to only one person' } });
  const reportingError = await reportingToError(suppliedReportingTo ? userData.reportingTo : undefined, undefined);
  if (reportingError) return res.status(400).json({ error: { message: reportingError } });
  const managerError = suppliedReportingTo ? '' : await managerAssignmentError(userData.manager, role);
  if (managerError) {
    return res.status(400).json({ error: { message: managerError } });
  }

  const additionalDirectorValidationError = await additionalDirectorError(userData.additionalDirectors, role);
  if (additionalDirectorValidationError) {
    return res.status(400).json({ error: { message: additionalDirectorValidationError } });
  }
  const scopeError = await managerScopeError(req.user, role, userData.manager, userData.additionalDirectors || []);
  if (scopeError) {
    return res.status(403).json({ error: { message: scopeError } });
  }

  if (role === 'admin') {
    if (userData.status && userData.status !== 'active') return res.status(400).json({ error: { message: 'The admin account must be active' } });
    await User.collection.createIndex({ role: 1 }, { name: 'one_admin_role', unique: true, partialFilterExpression: { role: 'admin' } });
  }
  let user;
  try {
    user = await User.create({ ...userData, passwordHash: await hashPassword(randomBytes(32).toString('hex')) });
  } catch (error) {
    if (role === 'admin' && error.code === 11000) return res.status(409).json({ error: { message: 'An admin already exists or this email or mobile number is already in use' } });
    throw error;
  }

  if (req.user?.role === 'superadmin') {
    try { await recordAudit('user', user._id, 'created', req.user._id, 'Account created by superadmin'); }
    catch { console.error('Unable to record superadmin user creation audit'); }
  }

  let welcomeEmailQueued = false;
  if (!req.skipWelcomeEmail && user.status === 'active') {
    try { welcomeEmailQueued = await queueWelcomeEmail(user, userData.manager); }
    catch { /* The user was created; report the queue failure without asking the admin to retry creation. */ }
  }

  res.status(201).json({ data: user, meta: { welcomeEmailQueued } });
}

export async function bulkCreateUsers(req, res) {
  if (!['admin', 'superadmin'].includes(req.user?.role)) return res.status(403).json({ error: { message: 'Only administrators can create users' } });
  if (env.isProduction) return res.status(404).json({ error: { message: 'Not found' } });
  await Promise.all(bulkUsersValidation.map((validator) => validator.run(req)));
  const validationError = firstValidationError(req);
  if (validationError) return res.status(400).json({ error: { message: validationError } });
  const rows = req.body?.users;
  const results = [];
  const roleOrder = new Map([['director', 0], ['manager', 1], ['team-lead', 2]]);
  const orderedRows = rows.map((row, index) => ({ row, index })).sort((a, b) => {
    const roleA = typeof a.row?.role === 'string' ? a.row.role.trim().toLowerCase() : '';
    const roleB = typeof b.row?.role === 'string' ? b.row.role.trim().toLowerCase() : '';
    return (roleOrder.get(roleA) ?? 3) - (roleOrder.get(roleB) ?? 3) || a.index - b.index;
  });
  for (const { index, row } of orderedRows) {
    const fail = (message) => results.push({ row: index + 2, status: 'failed', message });
    if (!row || typeof row !== 'object' || Array.isArray(row) || ['name', 'email', 'phone', 'role', 'managerEmail', 'designation', 'timezone'].some((key) => row[key] !== undefined && typeof row[key] !== 'string')) {
      fail('Invalid row values');
      continue;
    }
    const { name = '', email = '', phone = '', role = '', managerEmail = '', designation = '', timezone = 'UTC' } = row;
    const normalizedRole = role.trim().toLowerCase();
    const normalizedEmail = email.trim().toLowerCase();
    if (!name.trim() || name.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 254 || phone.length > 40 || !normalizePhone(phone) || designation.length > 120) {
      fail('Enter a valid name, email, phone and designation');
      continue;
    }
    if (normalizedRole === 'admin' || normalizedRole === 'superadmin' || !(await Role.exists({ name: normalizedRole }))) {
      fail('Select an existing non-admin account type');
      continue;
    }
    if (normalizedRole !== 'director' && !managerEmail.trim()) {
      fail(normalizedRole === 'manager' ? 'Managers must report to a director' : normalizedRole === 'team-lead' ? 'Team leads must report to a manager' : 'Team members must report to a team lead');
      continue;
    }
    const manager = managerEmail.trim() ? await User.findOne({ email: managerEmail.trim().toLowerCase(), status: 'active' }).select('_id') : null;
    if (managerEmail.trim() && !manager) {
      fail('Reporting person not found or inactive');
      continue;
    }
    const response = {
      statusCode: 200,
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; },
    };
    try {
      await createUser({ user: req.user, skipWelcomeEmail: true, body: { name: name.trim(), email: normalizedEmail, phone: phone.trim(), role: normalizedRole, designation: designation.trim(), timezone: timezone.trim() || 'UTC', status: 'active', manager: manager?._id } }, response);
      if (response.statusCode !== 201) {
        fail(response.body?.error?.message || 'Unable to create user');
        continue;
      }
      results.push({ row: index + 2, status: 'created', message: 'Created' });
      await recordAudit('user', response.body.data._id, 'bulk-created', req.user._id, 'Created through CSV import');
    } catch (error) {
      if (response.statusCode === 201) {
        console.error('Bulk user creation audit failed', { userId: String(response.body.data._id) });
        continue;
      }
      if (error.code === 11000) fail('An account with this email already exists');
      else if (error.name === 'ValidationError') fail('Invalid user data, including timezone');
      else { console.error('Bulk user creation failed', { row: index + 2, code: error.code }); fail('Unable to create user'); }
    }
  }
  return res.json({ data: results.sort((a, b) => a.row - b.row) });
}

export async function sendAccountEmails(req, res) {
  if (!['admin', 'superadmin'].includes(req.user?.role)) return res.status(403).json({ error: { message: 'Only administrators can send account emails' } });
  if (!env.email.enabled) return res.status(503).json({ error: { message: 'Email is not configured' } });
  const batchId = randomUUID();
  let queued = 0;
  let failed = 0;
  await recordAudit('user', req.user._id, 'bulk-account-email', req.user._id, 'Queued account emails for active users');
  const users = User.find({ status: 'active' }).select('name email role manager').cursor();
  for await (const user of users) {
    try {
      if (await queueWelcomeEmail(user, user.manager, undefined, { queueOnly: true, idempotencyKey: `bulk-welcome:${batchId}:${user._id}` })) queued++;
      else failed++;
    } catch { failed++; }
  }
  return res.json({ data: { queued, failed } });
}

export async function sendUserWelcomeEmail(req, res) {
  if (!['admin', 'superadmin'].includes(req.user?.role)) return res.status(403).json({ error: { message: 'Only administrators can send welcome emails' } });
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: { message: 'Invalid user ID' } });
  if (!env.email.enabled) return res.status(503).json({ error: { message: 'Email is not configured' } });
  const user = await User.findById(req.params.id);
  if (!user) return res.status(404).json({ error: { message: 'User not found' } });
  if (user.status !== 'active' || !user.email) return res.status(409).json({ error: { message: 'Welcome emails can only be sent to active users with an email address' } });
  await recordAudit('user', user._id, 'welcome-email-requested', req.user._id, 'Welcome email queued by administrator');
  const queued = await queueWelcomeEmail(user, user.manager, undefined, { idempotencyKey: `user-welcome-resend:${randomUUID()}` });
  if (!queued) return res.status(503).json({ error: { message: 'Unable to queue welcome email' } });
  return res.status(202).json({ data: { message: 'Welcome email queued' } });
}

export async function listUsers(req, res) {
  if (LEADERSHIP_ROLES.includes(req.user?.role)) {
    const userIds = (await descendantIds(req.user._id)).filter((id) => id !== String(req.user._id));
    const users = await User.find({ _id: { $in: userIds } }).sort({ createdAt: -1 }).limit(1000);
    return res.json({ data: users });
  }

  const page = Number(req.query?.page ?? 1);
  const limit = Number(req.query?.limit ?? 50);
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger((page - 1) * limit)) {
    return res.status(400).json({ error: { message: 'Enter a valid page and a limit between 1 and 100' } });
  }
  const filter = {};
  let usersQuery = User.find(filter);
  const [users, total] = await Promise.all([
    usersQuery.sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit),
    User.countDocuments(filter),
  ]);
  return res.json({ data: users, meta: { page, limit, total } });
}

export async function listHierarchyUsers(req, res) {
  const fields = 'name email phone designation role status manager additionalDirectors reportingTo territories timezone';

  if (LEADERSHIP_ROLES.includes(req.user.role)) {
    const userIds = (await descendantIds(req.user._id)).filter((id) => id !== String(req.user._id));
    const users = await User.find({ _id: { $in: userIds } }).select(fields).limit(1000);
    return res.json({ data: [req.user, ...users] });
  }

  const users = await User.find({ role: { $nin: PRIVILEGED_ROLES }, status: 'active' }).select(fields).limit(1000);
  return res.json({ data: users });
}

export async function getUser(req, res) {
  const user = await User.findById(req.params.id);

  if (!user) {
    return res.status(404).json({ error: { message: 'User not found' } });
  }

  const scopeError = await managerScopeError(req.user, user.role, user.manager, (user.additionalDirectors || []).map(String));
  if (scopeError) {
    return res.status(403).json({ error: { message: scopeError } });
  }

  return res.json({ data: user });
}
export async function updateUser(req, res) {
  if (req.body?.password !== undefined) return res.status(400).json({ error: { message: 'Use the administrator password action to change passwords' } });
  const update = allowedUserUpdate(stripPassword(req.body));
  if (update.department !== undefined) {
    if (!['admin', 'superadmin'].includes(req.user?.role)) return res.status(403).json({ error: { message: 'Only administrators can assign departments' } });
    if (update.department !== null && (typeof update.department !== 'string' || !mongoose.isValidObjectId(update.department))) return res.status(400).json({ error: { message: 'Select a valid department' } });
    if (update.department !== null && !(await Department.exists({ _id: update.department, status: 'active' }))) return res.status(400).json({ error: { message: 'Select an active department' } });
  }
  if (typeof update.role === 'string') update.role = update.role.trim().toLowerCase();
  if (update.role === 'superadmin') {
    return res.status(400).json({ error: { message: 'This role is no longer available' } });
  }
  const currentUser = await User.findById(req.params.id);

  if (!currentUser) {
    return res.status(404).json({ error: { message: 'User not found' } });
  }
  if (currentUser.role === 'superadmin') return res.status(403).json({ error: { message: 'Superadmin accounts cannot be changed here' } });
  const emailChanged = update.email !== undefined && String(update.email).trim().toLowerCase() !== String(currentUser.email).trim().toLowerCase();
  const requestedPhone = update.phone === undefined ? '' : normalizePhone(update.phone);
  const phoneChanged = update.phone !== undefined && (requestedPhone
    ? requestedPhone !== normalizePhone(currentUser.phone)
    : String(update.phone).trim() !== String(currentUser.phone || '').trim());
  const roleChanged = update.role !== undefined && update.role !== currentUser.role;
  if ((emailChanged || phoneChanged) && !['admin', 'superadmin'].includes(req.user?.role)) {
    return res.status(403).json({ error: { message: 'Only administrators can change login details' } });
  }
  if (!emailChanged) delete update.email;
  if (!phoneChanged) delete update.phone;
  const currentScopeError = await managerScopeError(
    req.user,
    currentUser.role,
    currentUser.manager,
    (currentUser.additionalDirectors || []).map(String),
  );
  if (currentScopeError) {
    return res.status(403).json({ error: { message: currentScopeError } });
  }
  if (update.role === 'admin' && currentUser.role !== 'admin') {
    return res.status(400).json({ error: { message: 'Only one admin is allowed' } });
  }
  if (roleChanged && (typeof update.role !== 'string' || !/^[a-z][a-z0-9-]{1,39}$/.test(update.role) || !(await Role.exists({ name: update.role })))) return res.status(400).json({ error: { message: 'Select a valid account type' } });
  if (currentUser.role === 'admin' && update.status && update.status !== 'active') {
    return res.status(400).json({ error: { message: 'The admin account must remain active' } });
  }

  const suppliedReportingTo = update.reportingTo !== undefined;
  if (suppliedReportingTo && !['admin', 'superadmin'].includes(req.user?.role)) {
    return res.status(403).json({ error: { message: 'Only administrators can configure reporting relationships' } });
  }

  if (req.user?.role === 'director' && update.role === 'manager') update.manager = req.user._id;
  if (req.user?.role === 'manager' && update.role === 'team-lead') update.manager = req.user._id;
  const additionalDirectors = cleanAdditionalDirectors(
    update.additionalDirectors === undefined ? currentUser.additionalDirectors : update.additionalDirectors,
    update.manager === undefined ? currentUser.manager : update.manager,
  );
  if (update.additionalDirectors !== undefined) update.additionalDirectors = additionalDirectors;
  if (additionalDirectors === null) {
    return res.status(400).json({ error: { message: 'Additional directors must be a list' } });
  }
  const role = update.role || currentUser.role;
  if (role === 'director' && ((update.department !== undefined && update.department !== null) || (update.role === 'director' && currentUser.role !== 'director' && update.department === undefined && currentUser.department))) {
    return res.status(400).json({ error: { message: 'Directors cannot belong to a department; clear the department first' } });
  }
  const managerId = update.manager === undefined ? currentUser.manager : update.manager;
  const reportingTo = cleanReportingTo(suppliedReportingTo ? update.reportingTo : currentUser.reportingTo, currentUser._id);
  if (reportingTo === null) return res.status(400).json({ error: { message: 'Reporting relationships must be a list' } });
  if (suppliedReportingTo) update.reportingTo = reportingTo;
  const reportingError = await reportingToError(suppliedReportingTo ? reportingTo : undefined, currentUser._id);
  if (reportingError) return res.status(400).json({ error: { message: reportingError } });
  const scopeError = await managerScopeError(req.user, role, managerId, additionalDirectors || []);
  if (scopeError) {
    return res.status(403).json({ error: { message: scopeError } });
  }

  if (update.phone !== undefined && !String(update.phone).trim()) {
    return res.status(400).json({ error: { message: 'Mobile number is required' } });
  }

  if (update.role) {
    const roleError = await roleLimitError(update.role, currentUser._id);
    if (roleError) {
      return res.status(400).json({ error: { message: roleError } });
    }

    if (PRIVILEGED_ROLES.includes(currentUser.role) && update.role !== currentUser.role) {
      return res.status(400).json({ error: { message: `One ${currentUser.role} is required` } });
    }
  }

  const additionalDirectorValidationError = await additionalDirectorError(additionalDirectors, role);
  if (additionalDirectorValidationError) {
    return res.status(400).json({ error: { message: additionalDirectorValidationError } });
  }
  if (req.user?.role === 'director' && update.additionalDirectors !== undefined && additionalDirectors?.length) {
    return res.status(403).json({ error: { message: 'Only administrators can add additional directors' } });
  }

  const adminClearingManager = ['admin', 'superadmin'].includes(req.user?.role) && update.manager === null;
  if (!adminClearingManager && (update.manager !== undefined || (!suppliedReportingTo && update.role !== undefined))) {
    const managerError = await managerAssignmentError(
      update.manager === undefined ? currentUser.manager : update.manager,
      update.role || currentUser.role,
      currentUser._id,
    );
    if (managerError) {
      return res.status(400).json({ error: { message: managerError } });
    }
  }

  if (!suppliedReportingTo && (update.manager !== undefined || update.additionalDirectors !== undefined)) {
    const previousManagers = new Set([currentUser.manager, ...(currentUser.additionalDirectors || [])].filter(Boolean).map(String));
    const otherReports = (reportingTo || []).filter((id) => !previousManagers.has(id));
    update.reportingTo = cleanReportingTo([managerId, ...(additionalDirectors || []), ...otherReports], currentUser._id);
    if (update.reportingTo.length > 10) return res.status(400).json({ error: { message: 'A user can report to at most 10 people' } });
  }

  const existingAssignments = new Set([currentUser.manager, ...(currentUser.additionalDirectors || []), ...(currentUser.reportingTo || [])].filter(Boolean).map(String));
  const newAssignments = new Set([managerId, ...(additionalDirectors || []), ...(update.reportingTo ?? currentUser.reportingTo ?? [])].filter(Boolean).map(String));
  const addedAssignments = [...newAssignments].filter((id) => !existingAssignments.has(id));
  if (role === 'director' && newAssignments.size && (currentUser.role !== 'director' || addedAssignments.length)) {
    return res.status(400).json({ error: { message: 'Directors cannot report to another person' } });
  }
  if (addedAssignments.length && newAssignments.size > 1) {
    return res.status(400).json({ error: { message: 'A user can report to only one person' } });
  }
  if (!suppliedReportingTo && update.manager && String(update.manager) !== String(currentUser.manager || '')) {
    const assignmentError = await reportingToError([String(update.manager)], currentUser._id);
    if (assignmentError) return res.status(400).json({ error: { message: assignmentError } });
  }

  const managerChangeError = await managerCanChange(currentUser, update);
  if (managerChangeError) {
    return res.status(400).json({ error: { message: managerChangeError } });
  }

  const previousReports = [...existingAssignments];
  const nextReports = [...newAssignments];
  const addedReports = nextReports.filter((id) => !previousReports.includes(id));
  const removedReports = previousReports.filter((id) => !nextReports.includes(id));

  const lockingAccount = update.status !== undefined && update.status !== 'active' && currentUser.status !== update.status;
  const departmentChanged = update.department !== undefined && String(currentUser.department || '') !== String(update.department || '');
  if (!roleChanged) delete update.role;
  if (lockingAccount || emailChanged || phoneChanged) update.sessionVersion = randomUUID();

  const updateWithAudit = async (session) => {
    if (lockingAccount) await recordAudit('user', currentUser._id, 'account-locked', req.user._id, 'Account access disabled', session);
    if (emailChanged || phoneChanged) await recordAudit('user', currentUser._id, 'login-details-changed', req.user._id, 'User login details changed', session);
    if (roleChanged) await recordAudit('user', currentUser._id, 'role-changed', req.user._id, 'User role changed', session);
    if (departmentChanged) await recordAudit('user', currentUser._id, 'department-changed', req.user._id, 'User department assignment changed', session);
    const options = { returnDocument: 'after', runValidators: true, ...(session ? { session } : {}) };
    const reportingUpdate = update.manager !== undefined || update.reportingTo !== undefined || update.additionalDirectors !== undefined;
    const unchangedArray = (field, values) => values.length
      ? { [field]: values }
      : { $or: [{ [field]: { $exists: false } }, { [field]: [] }] };
    const user = reportingUpdate
      ? await User.findOneAndUpdate({
        _id: req.params.id,
        $and: [
          { manager: currentUser.manager || null },
          unchangedArray('reportingTo', currentUser.reportingTo || []),
          unchangedArray('additionalDirectors', currentUser.additionalDirectors || []),
        ],
      }, update, options)
      : await User.findByIdAndUpdate(req.params.id, update, options);
    if (!user) throw Object.assign(new Error(reportingUpdate ? 'Reporting assignment changed. Refresh and try again.' : 'User not found'), { statusCode: reportingUpdate ? 409 : 404 });
    if (lockingAccount || emailChanged || phoneChanged) {
      await revokeAllSessions(user._id, session);
      await PasswordResetOtp.deleteMany({ user: user._id }, session ? { session } : {});
    }
    return user;
  };
  let user;
  try {
    user = lockingAccount || emailChanged || phoneChanged || roleChanged || departmentChanged
      ? await mongoose.connection.transaction(updateWithAudit)
      : await updateWithAudit();
  } catch (error) {
    if (error.statusCode === 404 || error.statusCode === 409) return res.status(error.statusCode).json({ error: { message: error.message } });
    throw error;
  }

  if ((addedReports.length || removedReports.length) && mongoose.connection.readyState === 1) {
    try {
      const people = await User.find({ _id: { $in: [...addedReports, ...removedReports] } }).select('name');
      const names = new Map(people.map((person) => [String(person._id), person.name]));
      const describe = (ids) => ids.map((id) => names.get(id) || 'a reporting person').join(', ');
      const body = [
        ...(addedReports.length ? [`You now report to ${describe(addedReports)}.`] : []),
        ...(removedReports.length ? [`You no longer report to ${describe(removedReports)}.`] : []),
      ].join(' ');
      await notifyUsers([user._id], { title: 'Reporting relationship updated', body, metadata: { type: 'user.reporting-changed' }, idempotencyKey: `reporting-change:${randomUUID()}` });
    } catch {
      console.error('Unable to send reporting relationship notification');
    }
  }

  return res.json({ data: user });
}

export async function resetUserPassword(req, res) {
  if (!['admin', 'superadmin'].includes(req.user?.role)) return res.status(403).json({ error: { message: 'Only administrators can reset user passwords' } });
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: { message: 'Invalid user ID' } });
  const password = req.body?.password;
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    return res.status(400).json({ error: { message: 'Password must be 8 to 128 characters' } });
  }
  const user = await User.findById(req.params.id);
  if (!user) return res.status(404).json({ error: { message: 'User not found' } });
  if (user.role === 'superadmin') return res.status(403).json({ error: { message: 'Superadmin passwords cannot be reset by an administrator' } });
  const passwordHash = await hashPassword(password);
  await PasswordResetOtp.deleteMany({ user: user._id });
  const updated = await User.findByIdAndUpdate(user._id, { passwordHash, passwordChangedAt: new Date(), sessionVersion: randomUUID() }, { returnDocument: 'after' });
  if (!updated) return res.status(404).json({ error: { message: 'User not found' } });
  await revokeAllSessions(user._id);
  await recordAudit('user', user._id, 'admin-password-reset', req.user._id, 'Password reset by administrator');
  return res.json({ data: { message: 'Password changed and existing sessions revoked' } });
}
