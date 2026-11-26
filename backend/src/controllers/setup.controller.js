import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { User } from '../models/user.model.js';
import { hashPassword } from '../services/password.service.js';

export async function setupStatus(req, res) {
  res.set('Cache-Control', 'no-store');
  return res.json({ available: !(await User.exists({})) });
}

export async function setupAdmin(req, res) {
  res.set('Cache-Control', 'no-store');
  const { setupSecret, name, email, phone, password } = req.body || {};
  if (typeof setupSecret !== 'string' || setupSecret.length > 1024) {
    return res.status(403).json({ error: { message: 'Setup unavailable or invalid setup secret' } });
  }

  const supplied = createHash('sha256').update(setupSecret).digest();
  const expected = createHash('sha256').update(env.authSecret).digest();
  if (!timingSafeEqual(supplied, expected) || await User.exists({})) {
    return res.status(403).json({ error: { message: 'Setup unavailable or invalid setup secret' } });
  }

  if (typeof name !== 'string' || !name.trim() || name.length > 120 ||
      typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
      typeof phone !== 'string' || !phone.trim() || phone.length > 40 ||
      typeof password !== 'string' || password.length < 8 || password.length > 128) {
    return res.status(400).json({ error: { message: 'Enter a valid name, email, phone and password of 8 to 128 characters' } });
  }

  // Keep the existing lock ID so old installations cannot reopen setup.
  const locks = mongoose.connection.collection('setup_locks');
  const claim = randomUUID();
  try {
    await locks.insertOne({ _id: 'first-superadmin', claim, createdAt: new Date() });
  } catch (error) {
    if (error.code === 11000) return res.status(403).json({ error: { message: 'Setup unavailable or invalid setup secret' } });
    throw error;
  }

  try {
    if (await User.exists({})) {
      await locks.deleteOne({ _id: 'first-superadmin', claim });
      return res.status(403).json({ error: { message: 'Setup unavailable or invalid setup secret' } });
    }
    await User.create({ name: name.trim(), email: email.trim().toLowerCase(), phone: phone.trim(), passwordHash: await hashPassword(password), role: 'admin', status: 'active' });
  } catch (error) {
    await locks.deleteOne({ _id: 'first-superadmin', claim });
    throw error;
  }
  return res.status(201).json({ message: 'Admin created' });
}
