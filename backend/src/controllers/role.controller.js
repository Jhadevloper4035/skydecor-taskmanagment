import { Role, ensureDefaultRoles } from '../models/role.model.js';
import { User } from '../models/user.model.js';

const PRIVILEGED_ROLES = ['admin'];

function roleName(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-');
}

export async function listRoles(req, res) {
  await ensureDefaultRoles();
  const roles = await Role.find({ name: { $ne: 'superadmin' } }).sort({ system: -1, name: 1 }).limit(100);
  res.json({ data: roles });
}

export async function createRole(req, res) {
  const name = roleName(req.body.name);
  const label = String(req.body.label || req.body.name || '').trim();

  if (!name.match(/^[a-z][a-z0-9-]{1,39}$/) || !label) {
    return res.status(400).json({ error: { message: 'Role name is required' } });
  }

  if (name === 'superadmin') return res.status(400).json({ error: { message: 'This role is no longer available' } });

  if (PRIVILEGED_ROLES.includes(name) && req.user?.role !== 'admin') {
    return res.status(403).json({ error: { message: 'Only admin can create privileged roles' } });
  }

  const role = await Role.findOne({ name });
  if (role) return res.json({ data: role });

  return res.status(201).json({ data: await Role.create({ name, label }) });
}

export async function updateRole(req, res) {
  const role = await Role.findById(req.params.id);
  if (!role) return res.status(404).json({ error: { message: 'Account type not found' } });
  if (role.system) return res.status(403).json({ error: { message: 'Built-in account types cannot be changed' } });

  const label = String(req.body.label || '').trim();
  if (!label) return res.status(400).json({ error: { message: 'Account type name is required' } });

  role.label = label;
  await role.save();
  return res.json({ data: role });
}

export async function deleteRole(req, res) {
  const role = await Role.findById(req.params.id);
  if (!role) return res.status(404).json({ error: { message: 'Account type not found' } });
  if (role.system) return res.status(403).json({ error: { message: 'Built-in account types cannot be deleted' } });
  if (await User.exists({ role: role.name })) {
    return res.status(409).json({ error: { message: 'Reassign users before deleting this account type' } });
  }

  await role.deleteOne();
  return res.status(204).end();
}
