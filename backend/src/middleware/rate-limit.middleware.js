import { createHash } from 'node:crypto';
import { RateLimit } from '../models/rate-limit.model.js';
import { normalizePhone } from '../services/phone.service.js';

function clientKey(req, scope, byIpOnly, byAccountOnly) {
  let identifier = byIpOnly ? '' : String(req.user?._id ?? req.body?.identifier ?? req.body?.email ?? '').toLowerCase().trim();
  if (scope === 'login-account' && !identifier.includes('@')) identifier = normalizePhone(identifier) || identifier.replace(/\D/g, '');
  const accountHash = identifier ? createHash('sha256').update(identifier).digest('hex') : '';
  return `${scope}:${byAccountOnly ? '' : req.ip}:${accountHash}`;
}

export function rateLimit({ scope, limit, windowMs, byIpOnly = false, byAccountOnly = false, skipSuccessful = false }) {
  return async (req, res, next) => {
    const key = clientKey(req, scope, byIpOnly, byAccountOnly);
    const now = new Date();
    const windowExpiresAt = new Date(Date.now() + windowMs);
    const hit = await RateLimit.findOneAndUpdate(
      { key },
      [
        {
          $set: {
            key,
            count: {
              $cond: [{ $gt: ['$windowExpiresAt', now] }, { $add: [{ $ifNull: ['$count', 0] }, 1] }, 1],
            },
            windowExpiresAt: {
              $cond: [{ $gt: ['$windowExpiresAt', now] }, '$windowExpiresAt', windowExpiresAt],
            },
          },
        },
      ],
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true, updatePipeline: true },
    );

    if (hit.count > limit) {
      res.set('Retry-After', String(Math.ceil((hit.windowExpiresAt.getTime() - Date.now()) / 1000)));
      return res.status(429).json({ error: { message: 'Too many attempts. Try again later.' } });
    }

    if (skipSuccessful) {
      res.once('finish', () => {
        if (res.statusCode < 400) {
          RateLimit.updateOne({ key, windowExpiresAt: hit.windowExpiresAt, count: { $gt: 0 } }, { $inc: { count: -1 } })
            .catch(() => console.error('Could not update successful request rate limit'));
        }
      });
    }
    return next();
  };
}
