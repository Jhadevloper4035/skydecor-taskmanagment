import { User } from '../models/user.model.js';
import { PasswordResetOtp } from '../models/password-reset-otp.model.js';
import { createPasswordResetCode, hashPassword, hashPasswordResetCode, verifyPassword, verifyPasswordResetCode } from '../services/password.service.js';
import { createSession, revokeAllSessions, rotateSession, revokeSession } from '../services/auth-session.service.js';
import { sendPasswordResetOtp } from '../services/notification.service.js';
import { env } from '../config/env.js';
import { recordAudit } from '../services/audit.service.js';
import { verifyAccessToken } from '../services/token.service.js';
import { randomUUID } from 'node:crypto';
import { normalizePhone } from '../services/phone.service.js';

const REFRESH_COOKIE = 'sales_crm_refresh';
const PASSWORD_RESET_TTL_MS = 10 * 60 * 1000;
const PASSWORD_RESET_MAX_ATTEMPTS = 5;

function validEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;
}

function validNewPassword(value) {
  return typeof value === 'string' && value.length >= 8 && value.length <= 128;
}

function cookieOptions(expiresAt) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: reqIsSecure(),
    expires: expiresAt,
    path: '/api/auth',
  };
}

function reqIsSecure() {
  return process.env.NODE_ENV === 'production';
}

function readCookie(req, name) {
  return String(req.headers.cookie || '')
    .split(';')
    .map((part) => part.trim().split('='))
    .find(([key]) => key === name)?.[1];
}

function setRefreshCookie(res, refreshToken, expiresAt) {
  res.cookie(REFRESH_COOKIE, refreshToken, cookieOptions(expiresAt));
}

function clearRefreshCookie(res) {
  res.clearCookie(REFRESH_COOKIE, { ...cookieOptions(new Date(0)), expires: undefined });
}

function refreshTokenFrom(req) {
  return readCookie(req, REFRESH_COOKIE) || req.body?.refreshToken;
}

function authResponse(session) {
  return {
    token: session.accessToken,
    accessToken: session.accessToken,
    accessTokenExpiresAt: session.accessTokenExpiresAt,
    user: session.user,
  };
}

function logAuth(event, req, details = {}) {
  console.info(JSON.stringify({ event, environment: process.env.NODE_ENV || 'development', ip: req.ip, ...details }));
}

export async function login(req, res) {
  const { password } = req.body || {};
  const identifier = String(req.body?.identifier ?? req.body?.email ?? '').trim();
  const normalizedIdentifier = identifier.toLowerCase();
  const normalizedPhone = identifier.replace(/\D/g, '');

  if (!identifier || !password) {
    logAuth('auth.login.missing_credentials', req);
    return res.status(400).json({ error: { message: 'User ID and password are required' } });
  }

  let user;
  if (identifier.includes('@')) {
    user = await User.findOne({ email: normalizedIdentifier }).select('+passwordHash +sessionVersion');
  } else if (/^[\d+().\s-]+$/.test(identifier) && normalizedPhone.length >= 6 && normalizedPhone.length <= 20) {
    const indianPhone = normalizePhone(identifier);
    const digits = indianPhone ? indianPhone.slice(3) : normalizedPhone;
    const countryPrefix = indianPhone ? '(?:\\+?9[()\\s.-]*1[()\\s.-]*)?' : '';
    const phonePattern = new RegExp(`^[+()\\s.-]*${countryPrefix}${digits.split('').join('[()\\s.-]*')}[()\\s.-]*$`);
    const matches = await User.find({ phone: phonePattern }).select('+passwordHash +sessionVersion').limit(2);
    if (matches.length === 1) [user] = matches;
  }

  if (!user || user.status !== 'active' || (user.role === 'superadmin' && await User.countDocuments({ role: 'superadmin' }) !== 1) || !(await verifyPassword(password, user.passwordHash))) {
    logAuth('auth.login.failed', req);
    return res.status(401).json({ error: { message: 'Invalid user ID or password' } });
  }

  user.lastLoginAt = new Date();
  await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: user.lastLoginAt } });

  const session = await createSession(user, req);
  setRefreshCookie(res, session.refreshToken, session.refreshTokenExpiresAt);
  logAuth('auth.login.succeeded', req, { userId: String(user._id) });

  return res.json({ data: authResponse({ ...session, user }) });
}

export function me(req, res) {
  res.json({ data: req.user });
}

export async function refresh(req, res) {
  const session = await rotateSession(refreshTokenFrom(req), req);

  if (!session) {
    clearRefreshCookie(res);
    logAuth('auth.refresh.failed', req);
    return res.status(401).json({ error: { message: 'Authentication required' } });
  }

  setRefreshCookie(res, session.refreshToken, session.refreshTokenExpiresAt);
  logAuth('auth.refresh.succeeded', req, { userId: String(session.user._id) });
  return res.json({ data: authResponse(session) });
}

export async function logout(req, res) {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  await revokeSession(refreshTokenFrom(req), token ? verifyAccessToken(token) : null);
  clearRefreshCookie(res);
  logAuth('auth.logout', req);
  return res.json({ data: { ok: true } });
}

export async function requestPasswordReset(req, res) {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!validEmail(email)) {
    return res.status(400).json({ error: { message: 'Enter a valid email address' } });
  }
  if (!env.email.enabled) {
    return res.status(503).json({ error: { message: 'Password reset email is not configured' } });
  }

  const user = await User.findOne({ email, status: 'active' });
  const message = 'If an active account uses this email, a reset code will be sent if email delivery is available.';
  if (!user) {
    return res.json({ data: { message } });
  }

  const code = createPasswordResetCode();
  await PasswordResetOtp.findOneAndUpdate(
    { user: user._id },
    { $set: { codeHash: hashPasswordResetCode(code), attempts: 0, expiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MS) } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  );

  let emailSent = false;
  try {
    emailSent = await sendPasswordResetOtp(user.email, code, undefined, user._id);
  } catch {
    // Keep the response identical for unknown accounts and delivery failures.
  }
  if (!emailSent) {
    logAuth('auth.password_reset.email_failed', req, { userId: String(user._id) });
  } else {
    logAuth('auth.password_reset.requested', req, { userId: String(user._id) });
  }

  return res.json({ data: { message } });
}

export async function resetPassword(req, res) {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const code = String(req.body?.code || '').trim();
  const password = req.body?.password;
  if (!validEmail(email) || !/^\d{6}$/.test(code) || !validNewPassword(password)) {
    return res.status(400).json({ error: { message: 'Enter your email, the six-digit code, and a password of 8 to 128 characters' } });
  }

  const user = await User.findOne({ email, status: 'active' });
  const now = new Date();
  const otp = user && await PasswordResetOtp.findOneAndUpdate(
    { user: user._id, expiresAt: { $gt: now }, attempts: { $lt: PASSWORD_RESET_MAX_ATTEMPTS } },
    { $inc: { attempts: 1 } },
    { returnDocument: 'after' },
  ).select('+codeHash');
  if (!otp || !verifyPasswordResetCode(code, otp.codeHash)) {
    logAuth('auth.password_reset.failed', req);
    return res.status(400).json({ error: { message: 'The reset code is invalid or expired' } });
  }

  const consumedOtp = await PasswordResetOtp.findOneAndDelete({
    _id: otp._id,
    codeHash: hashPasswordResetCode(code),
    expiresAt: { $gt: now },
  });
  if (!consumedOtp) {
    return res.status(400).json({ error: { message: 'The reset code is invalid or expired' } });
  }

  await User.updateOne({ _id: user._id }, { $set: { passwordHash: await hashPassword(password), passwordChangedAt: now, sessionVersion: randomUUID() } });
  await revokeAllSessions(user._id);
  await recordAudit('user', user._id, 'password-reset', user._id, 'Password reset verified by email OTP');
  clearRefreshCookie(res);
  logAuth('auth.password_reset.completed', req, { userId: String(user._id) });
  return res.json({ data: { message: 'Password changed. Sign in with your new password.' } });
}

export async function changePassword(req, res) {
  const currentPassword = req.body?.currentPassword;
  const password = req.body?.password;
  if (typeof currentPassword !== 'string' || !validNewPassword(password)) {
    return res.status(400).json({ error: { message: 'Enter your current password and a new password of 8 to 128 characters' } });
  }

  const user = await User.findById(req.user._id).select('+passwordHash');
  if (!user || user.status !== 'active' || !(await verifyPassword(currentPassword, user.passwordHash))) {
    logAuth('auth.password_change.failed', req, { userId: String(req.user._id) });
    return res.status(400).json({ error: { message: 'Current password is incorrect' } });
  }

  const now = new Date();
  await User.updateOne({ _id: user._id }, { $set: { passwordHash: await hashPassword(password), passwordChangedAt: now, sessionVersion: randomUUID() } });
  await revokeAllSessions(user._id);
  await recordAudit('user', user._id, 'password-changed', user._id, 'Password changed after current password verification');
  clearRefreshCookie(res);
  logAuth('auth.password_change.completed', req, { userId: String(user._id) });
  return res.json({ data: { message: 'Password changed. Sign in with your new password.' } });
}
