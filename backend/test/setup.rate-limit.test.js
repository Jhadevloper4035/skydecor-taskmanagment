import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rateLimit } from '../src/middleware/rate-limit.middleware.js';
import { RateLimit } from '../src/models/rate-limit.model.js';

test('setup rate limit cannot be bypassed by changing the email', async () => {
  const original = RateLimit.findOneAndUpdate;
  const keys = [];
  RateLimit.findOneAndUpdate = async (filter) => {
    keys.push(filter.key);
    return { count: 1, windowExpiresAt: new Date(Date.now() + 60000) };
  };
  try {
    const limiter = rateLimit({ scope: 'setup', limit: 5, windowMs: 60000, byIpOnly: true });
    await limiter({ ip: '127.0.0.1', body: { email: 'first@example.com' } }, {}, () => {});
    await limiter({ ip: '127.0.0.1', body: { email: 'second@example.com' } }, {}, () => {});
    assert.equal(keys[0], keys[1]);
  } finally {
    RateLimit.findOneAndUpdate = original;
  }
});

test('login account limit normalizes phone punctuation and is shared across IPs', async () => {
  const original = RateLimit.findOneAndUpdate;
  const keys = [];
  RateLimit.findOneAndUpdate = async (filter) => { keys.push(filter.key); return { count: 1, windowExpiresAt: new Date(Date.now() + 60000) }; };
  try {
    const limiter = rateLimit({ scope: 'login-account', limit: 10, windowMs: 60000, byAccountOnly: true });
    await limiter({ ip: '127.0.0.1', body: { identifier: '987-654-3210' } }, {}, () => {});
    await limiter({ ip: '127.0.0.2', body: { identifier: '9876543210' } }, {}, () => {});
    assert.equal(keys[0], keys[1]);
    assert.doesNotMatch(keys[0], /9876543210/);
  } finally { RateLimit.findOneAndUpdate = original; }
});
