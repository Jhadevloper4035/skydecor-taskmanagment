import { AuthSession } from '../models/auth-session.model.js';
import { AuthSessionFamily } from '../models/auth-session-family.model.js';
import { BlockedToken } from '../models/blocked-token.model.js';
import { ACCESS_TOKEN_TTL_SECONDS, createAccessToken, createRefreshToken, hashRefreshToken } from './token.service.js';
import { randomUUID } from 'node:crypto';

export function createAccessTokenPair(user, familyId) {
  const accessToken = createAccessToken(user, { familyId });
  const [, payload] = accessToken.split('.');
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  return {
    accessToken,
    accessTokenJti: claims.jti,
    accessTokenExpiresAt: new Date(claims.exp * 1000),
  };
}

export async function createSession(user, req) {
  const refreshToken = createRefreshToken();
  const tokenHash = hashRefreshToken(refreshToken);
  const familyId = randomUUID();
  const access = createAccessTokenPair(user, familyId);
  const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);

  await AuthSessionFamily.create({ _id: familyId, user: user._id, expiresAt });
  await AuthSession.create({
    user: user._id,
    tokenHash,
    accessTokenJti: access.accessTokenJti,
    sessionVersion: user.sessionVersion || null,
    familyId,
    userAgent: String(req.get('user-agent') || '').slice(0, 300),
    ipAddress: req.ip,
    expiresAt,
  });

  return { ...access, refreshToken, refreshTokenExpiresAt: expiresAt };
}

export async function blockAccessToken(claims) {
  if (!claims?.jti || !claims.exp) return;

  await BlockedToken.updateOne(
    { jti: claims.jti },
    {
      $setOnInsert: {
        jti: claims.jti,
        user: claims.sub,
        expiresAt: new Date(claims.exp * 1000),
      },
    },
    { upsert: true },
  );
}

export async function isAccessTokenBlocked(claims) {
  if (claims?.jti && await BlockedToken.exists({ jti: claims.jti })) return true;
  if (claims?.familyId && !(await AuthSessionFamily.exists({ _id: claims.familyId, user: claims.sub, revokedAt: null, expiresAt: { $gt: new Date() } }))) return true;
  return false;
}

async function updateFamily(filter, update, options) {
  try {
    return await AuthSessionFamily.findOneAndUpdate(filter, update, options);
  } catch (error) {
    if (error.code !== 11000) throw error;
    return AuthSessionFamily.findOneAndUpdate(filter, update, { ...options, upsert: false });
  }
}

async function sessionFamilyId(session) {
  if (session.familyId) return session.familyId;
  let current = session;
  const visited = new Set();
  while (current.tokenHash) {
    if (visited.has(current.tokenHash)) throw new Error('Invalid refresh session history');
    visited.add(current.tokenHash);
    const parent = await AuthSession.findOne({ user: session.user._id, replacedBy: current.tokenHash }).select('_id tokenHash familyId');
    if (!parent) break;
    if (parent.familyId) return parent.familyId;
    current = parent;
  }
  return String(current._id);
}

export async function rotateSession(refreshToken, req) {
  if (!refreshToken) return null;

  const now = new Date();
  const tokenHash = hashRefreshToken(refreshToken);
  const newRefreshToken = createRefreshToken();
  const newTokenHash = hashRefreshToken(newRefreshToken);
  const session = await AuthSession.findOneAndUpdate(
    { tokenHash, revokedAt: null, expiresAt: { $gt: now } },
    { revokedAt: now, replacedBy: newTokenHash },
    { returnDocument: 'after' },
  ).populate({ path: 'user', select: '+sessionVersion' });

  if (!session) {
    const reused = await AuthSession.findOne({ tokenHash }).populate('user');
    if (reused?.revokedAt && reused.user?._id) {
      const familyId = await sessionFamilyId(reused);
      await updateFamily({ _id: familyId }, { $setOnInsert: { user: reused.user._id }, $set: { revokedAt: now }, $max: { expiresAt: reused.expiresAt } }, { upsert: true, returnDocument: 'after' });
      await blockAccessToken({ jti: reused.accessTokenJti, exp: Math.floor(Date.now() / 1000) + ACCESS_TOKEN_TTL_SECONDS, sub: reused.user._id });
    }
    return null;
  }

  if (session.user?.status !== 'active' || (session.sessionVersion || null) !== (session.user?.sessionVersion || null)) {
    return null;
  }

  const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
  const familyId = await sessionFamilyId(session);
  const family = await updateFamily({ _id: familyId }, { $setOnInsert: { user: session.user._id }, $max: { expiresAt } }, { upsert: true, returnDocument: 'after' });
  if (!family || family.revokedAt) return null;
  const access = createAccessTokenPair(session.user, familyId);

  await blockAccessToken({ jti: session.accessTokenJti, exp: Math.floor(Date.now() / 1000) + ACCESS_TOKEN_TTL_SECONDS, sub: session.user._id });

  await AuthSession.create({
    user: session.user._id,
    tokenHash: newTokenHash,
    accessTokenJti: access.accessTokenJti,
    sessionVersion: session.user.sessionVersion || null,
    familyId,
    userAgent: String(req.get('user-agent') || '').slice(0, 300),
    ipAddress: req.ip,
    expiresAt,
  });

  return { ...access, refreshToken: newRefreshToken, refreshTokenExpiresAt: expiresAt, user: session.user };
}

export async function revokeSession(refreshToken, claims) {
  if (refreshToken) {
    const session = await AuthSession.findOneAndUpdate(
      { tokenHash: hashRefreshToken(refreshToken), revokedAt: null },
      { revokedAt: new Date() },
      { returnDocument: 'after' },
    );
    if (session?.accessTokenJti) {
      await blockAccessToken({ jti: session.accessTokenJti, exp: claims?.exp || Math.floor(Date.now() / 1000) + ACCESS_TOKEN_TTL_SECONDS, sub: session.user });
    }
  }

  await blockAccessToken(claims);
}

export async function revokeAllSessions(userId, session) {
  await AuthSession.updateMany({ user: userId, revokedAt: null }, { $set: { revokedAt: new Date() } }, session ? { session } : {});
}
