import { createHash, timingSafeEqual } from 'node:crypto';
import { env } from '../config/env.js';
import { User } from '../models/user.model.js';
import { hashPassword } from '../services/password.service.js';
import { recordAudit } from '../services/audit.service.js';

export async function setupStatus(req, res) {
  res.set('Cache-Control', 'no-store');
  return res.json({ available: !(await User.exists({ role: 'admin' })) });
}

export async function setupAdmin(req, res) {
  res.set('Cache-Control', 'no-store');
  const { setupSecret, name, email, phone, password } = req.body || {};
  if (typeof setupSecret !== 'string' || setupSecret.length > 1024) {
    return res.status(403).json({ error: { message: 'Setup unavailable or invalid setup secret' } });
  }

  const supplied = createHash('sha256').update(setupSecret).digest();
  const expected = createHash('sha256').update(env.authSecret).digest();
  if (!timingSafeEqual(supplied, expected) || await User.exists({ role: 'admin' })) {
    return res.status(403).json({ error: { message: 'Setup unavailable or invalid setup secret' } });
  }

  if (typeof name !== 'string' || !name.trim() || name.length > 120 ||
      typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
      typeof phone !== 'string' || !phone.trim() || phone.length > 40 ||
      typeof password !== 'string' || password.length < 8 || password.length > 128) {
    return res.status(400).json({ error: { message: 'Enter a valid name, email, phone and password of 8 to 128 characters' } });
  }

  // The partial unique index prevents concurrent setup requests from creating two admins.
  await User.collection.createIndex({ role: 1 }, { name: 'one_admin_role', unique: true, partialFilterExpression: { role: 'admin' } });
  try {
    await User.create({ name: name.trim(), email: email.trim().toLowerCase(), phone: phone.trim(), passwordHash: await hashPassword(password), role: 'admin', status: 'active' });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: { message: 'An admin already exists or this email is already in use' } });
    throw error;
  }
  return res.status(201).json({ message: 'Admin created' });
}

export async function createSuperadmin(req, res) {
  const { name, email, phone, password } = req.body || {};
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 120 ||
      typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
      typeof phone !== 'string' || !phone.trim() || phone.length > 40 ||
      typeof password !== 'string' || password.length < 8 || password.length > 128) {
    return res.status(400).json({ error: { message: 'Enter a valid name, email, phone and password of 8 to 128 characters' } });
  }
  await User.collection.createIndex({ role: 1 }, { name: 'one_superadmin_role', unique: true, partialFilterExpression: { role: 'superadmin' } });
  try {
    const user = await User.create({ name: name.trim(), email: email.trim().toLowerCase(), phone: phone.trim(), passwordHash: await hashPassword(password), role: 'superadmin', status: 'active' });
    await recordAudit('user', user._id, 'superadmin-created', req.user._id);
    return res.status(201).json({ data: { _id: user._id, name: user.name, email: user.email, role: user.role } });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: { message: 'A superadmin already exists or this email is already in use' } });
    throw error;
  }
}
