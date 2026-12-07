import { createHash, timingSafeEqual } from 'node:crypto';
import { env } from '../config/env.js';
import { User } from '../models/user.model.js';
import { hashPassword } from '../services/password.service.js';

export async function setupStatus(req, res) {
  res.set('Cache-Control', 'no-store');
  return res.json({ available: Boolean(env.setupSecret) && !(await User.exists({ role: 'admin' })) });
}

export async function setupAdmin(req, res) {
  res.set('Cache-Control', 'no-store');
  const { setupSecret, name, email, phone, password } = req.body || {};
  if (!env.setupSecret || typeof setupSecret !== 'string' || setupSecret.length > 1024) {
    return res.status(403).json({ error: { message: 'Setup unavailable or invalid setup secret' } });
  }

  const supplied = createHash('sha256').update(setupSecret).digest();
  const expected = createHash('sha256').update(env.setupSecret).digest();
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
    if (error.code === 11000) return res.status(409).json({ error: { message: 'An admin already exists or this email or mobile number is already in use' } });
    throw error;
  }
  return res.status(201).json({ message: 'Admin created' });
}
