import { User } from '../models/user.model.js';
import { verifyPassword } from '../services/password.service.js';
import { createSession, rotateSession, revokeSession } from '../services/auth-session.service.js';
import { verifyAccessToken } from '../services/token.service.js';

const REFRESH_COOKIE = 'sales_crm_refresh';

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
  const { password } = req.body;
  const identifier = String(req.body.identifier ?? req.body.email ?? '').trim();
  const normalizedIdentifier = identifier.toLowerCase();
  const normalizedPhone = identifier.replace(/[^\d+]/g, '');

  if (!identifier || !password) {
    logAuth('auth.login.missing_credentials', req);
    return res.status(400).json({ error: { message: 'User ID and password are required' } });
  }

  const loginFilters = [{ email: normalizedIdentifier }, { phone: identifier }];
  if (normalizedPhone !== identifier) loginFilters.push({ phone: normalizedPhone });

  const user = await User.findOne({ $or: loginFilters }).select('+passwordHash');

  if (!user || user.status !== 'active' || !(await verifyPassword(password, user.passwordHash))) {
    logAuth('auth.login.failed', req, { identifier: normalizedIdentifier });
    return res.status(401).json({ error: { message: 'Invalid user ID or password' } });
  }

  user.lastLoginAt = new Date();
  await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: user.lastLoginAt } });

  const session = await createSession(user, req);
  setRefreshCookie(res, session.refreshToken, session.refreshTokenExpiresAt);
  logAuth('auth.login.succeeded', req, { userId: String(user._id), identifier: normalizedIdentifier });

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
