import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import nodemailer from 'nodemailer';
import { env } from '../src/config/env.js';
import { requestPasswordReset } from '../src/controllers/auth.controller.js';
import { Notification } from '../src/models/notification.model.js';
import { PasswordResetOtp } from '../src/models/password-reset-otp.model.js';
import { RateLimit } from '../src/models/rate-limit.model.js';
import { User } from '../src/models/user.model.js';
import { authRouter } from '../src/routes/auth.routes.js';

test('login route limits the same identifier across different IP addresses', async () => {
  const originalRateLimit = RateLimit.findOneAndUpdate;
  const originalUserFind = User.findOne;
  const originalUserFindByPhone = User.find;
  const counts = new Map();
  RateLimit.findOneAndUpdate = async ({ key }) => {
    const count = (counts.get(key) || 0) + 1;
    counts.set(key, count);
    return { count, windowExpiresAt: new Date(Date.now() + 60000) };
  };
  User.findOne = () => ({ select: async () => null });
  User.find = () => ({ select() { return this; }, limit: async () => [] });
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json());
  app.use('/api/auth', authRouter);
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  try {
    for (const identifiers of [['USER@example.com', 'user@example.com'], ['987-654-3210', '9876543210']]) {
      for (let attempt = 1; attempt <= 11; attempt += 1) {
        const response = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `192.0.2.${attempt}` },
          body: JSON.stringify({ identifier: identifiers[attempt % 2], password: 'incorrect' }),
        });
        assert.equal(response.status, attempt <= 10 ? 401 : 429);
      }
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
    RateLimit.findOneAndUpdate = originalRateLimit;
    User.findOne = originalUserFind;
    User.find = originalUserFindByPhone;
  }
});

test('password reset does not reveal an account when email delivery fails', async () => {
  const original = {
    enabled: env.email.enabled,
    findUser: User.findOne,
    saveOtp: PasswordResetOtp.findOneAndUpdate,
    createNotification: Notification.create,
    createTransport: nodemailer.createTransport,
  };
  env.email.enabled = true;
  PasswordResetOtp.findOneAndUpdate = async () => ({});
  Notification.create = async () => ({});
  nodemailer.createTransport = () => ({ sendMail: async () => { throw new Error('SMTP unavailable'); } });
  const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });
  try {
    User.findOne = async () => null;
    const unknown = response();
    await requestPasswordReset({ body: { email: 'unknown@example.com' }, ip: '127.0.0.1' }, unknown);
    User.findOne = async () => ({ _id: 'user-1', email: 'known@example.com' });
    const known = response();
    await requestPasswordReset({ body: { email: 'known@example.com' }, ip: '127.0.0.1' }, known);
    assert.equal(known.statusCode, 200);
    assert.equal(known.statusCode, unknown.statusCode);
    assert.deepEqual(known.body, unknown.body);
  } finally {
    env.email.enabled = original.enabled;
    User.findOne = original.findUser;
    PasswordResetOtp.findOneAndUpdate = original.saveOtp;
    Notification.create = original.createNotification;
    nodemailer.createTransport = original.createTransport;
  }
});
