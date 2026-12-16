import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EventEmitter } from 'node:events';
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
    await limiter({ ip: '127.0.0.3', body: { identifier: '+91 9876543210' } }, {}, () => {});
    assert.equal(keys[0], keys[1]);
    assert.equal(keys[0], keys[2]);
    assert.doesNotMatch(keys[0], /9876543210/);
  } finally { RateLimit.findOneAndUpdate = original; }
});

test('login account limit separates IPs and releases successful attempts', async () => {
  const originalFind = RateLimit.findOneAndUpdate;
  const originalUpdate = RateLimit.updateOne;
  const keys = [];
  const released = [];
  const expires = new Date(Date.now() + 60000);
  RateLimit.findOneAndUpdate = async ({ key }) => { keys.push(key); return { count: 1, windowExpiresAt: expires }; };
  RateLimit.updateOne = async (filter) => { released.push(filter); };
  try {
    const limiter = rateLimit({ scope: 'login-account', limit: 10, windowMs: 60000, skipSuccessful: true });
    let finish;
    const response = { statusCode: 200, once: (_event, callback) => { finish = callback; } };
    await limiter({ ip: '127.0.0.1', body: { identifier: '987-654-3210' } }, response, () => {});
    finish();
    await limiter({ ip: '127.0.0.2', body: { identifier: '9876543210' } }, response, () => {});
    assert.notEqual(keys[0], keys[1]);
    assert.equal(released.length, 1);
    assert.equal(released[0].key, keys[0]);
    assert.equal(released[0].windowExpiresAt, expires);
  } finally {
    RateLimit.findOneAndUpdate = originalFind;
    RateLimit.updateOne = originalUpdate;
  }
});

test('login failures are limited per normalized account and IP, while successes are released', async () => {
  const originalFind = RateLimit.findOneAndUpdate;
  const originalUpdate = RateLimit.updateOne;
  const counts = new Map();
  const expires = new Date(Date.now() + 60000);
  RateLimit.findOneAndUpdate = async ({ key }) => {
    const count = (counts.get(key) || 0) + 1;
    counts.set(key, count);
    return { count, windowExpiresAt: expires };
  };
  RateLimit.updateOne = async ({ key }) => { counts.set(key, counts.get(key) - 1); };
  const limiter = rateLimit({ scope: 'login-account', limit: 10, windowMs: 60000, skipSuccessful: true });
  async function attempt(ip, identifier, status) {
    const response = new EventEmitter();
    response.statusCode = 200;
    response.set = () => response;
    response.status = (code) => { response.statusCode = code; return response; };
    response.json = () => response;
    let called = false;
    await limiter({ ip, body: { identifier } }, response, () => { called = true; response.statusCode = status; });
    if (called) response.emit('finish');
    return response.statusCode;
  }
  try {
    for (let i = 0; i < 15; i += 1) assert.equal(await attempt('127.0.0.1', '+91 98765-43210', 200), 200);
    for (let i = 0; i < 10; i += 1) assert.equal(await attempt('127.0.0.1', '919876543210', 401), 401);
    assert.equal(await attempt('127.0.0.1', '+91 (98765) 43210', 401), 429);
    assert.equal(await attempt('127.0.0.2', '+91 98765 43210', 401), 401);
    assert.equal(await attempt('127.0.0.1', 'someone@example.com', 401), 401);
  } finally {
    RateLimit.findOneAndUpdate = originalFind;
    RateLimit.updateOne = originalUpdate;
  }
});
