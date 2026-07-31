import { Role, ensureDefaultRoles } from '../models/role.model.js';

const PRIVILEGED_ROLES = ['superadmin', 'admin'];

function roleName(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-');
}

export async function listRoles(req, res) {
  await ensureDefaultRoles();
  const roles = await Role.find().sort({ system: -1, name: 1 }).limit(100);
  res.json({ data: roles });
}

export async function createRole(req, res) {
  const name = roleName(req.body.name);
  const label = String(req.body.label || req.body.name || '').trim();

  if (!name.match(/^[a-z][a-z0-9-]{1,39}$/) || !label) {
    return res.status(400).json({ error: { message: 'Role name is required' } });
  }

  if (PRIVILEGED_ROLES.includes(name) && req.user?.role !== 'superadmin') {
    return res.status(403).json({ error: { message: 'Only superadmin can create privileged roles' } });
  }

  const role = await Role.findOne({ name });
  if (role) return res.json({ data: role });

  return res.status(201).json({ data: await Role.create({ name, label }) });
}
