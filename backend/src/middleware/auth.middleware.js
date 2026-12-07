import { User } from '../models/user.model.js';
import { isAccessTokenBlocked } from '../services/auth-session.service.js';
import { verifyAccessToken } from '../services/token.service.js';

function authError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}
export async function authenticate(req, res, next) {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const claims = token ? verifyAccessToken(token) : null;

  if (!claims || await isAccessTokenBlocked(claims)) {
    return next(authError(401, 'Authentication required'));
  }

  const user = await User.findById(claims.sub).select('+sessionVersion');

  if (!user || user.status !== 'active' || (claims.sessionVersion || null) !== (user.sessionVersion || null) || (user.passwordChangedAt && claims.iat < Math.floor(user.passwordChangedAt.getTime() / 1000))) {
    return next(authError(401, 'Authentication required'));
  }

  req.user = user;
  return next();
}

export function authorizeRoles(...roles) {
  return (req, res, next) => {
    if (!req.user || !(roles.includes(req.user.role) || (req.user.role === 'superadmin' && roles.includes('admin')))) {
      return next(authError(403, 'Forbidden'));
    }

    return next();
  };
}
