import mongoose from 'mongoose';
import nodemailer from 'nodemailer';
import { env } from '../config/env.js';
import { Notification } from '../models/notification.model.js';
import { User } from '../models/user.model.js';

const MAX_EMAIL_ATTEMPTS = 5;
const EMAIL_RETRY_BASE_MS = 5 * 60 * 1000;
const EMAIL_PROCESSING_TIMEOUT_MS = 30 * 60 * 1000;

let transporter;

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function roleLabel(role) {
  return String(role || 'Team member').split('-').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' ');
}

export function buildWelcomeEmail({ name, email, role, reportingPerson, passwordSetupUrl }) {
  const safeName = escapeHtml(name);
  const safeEmail = escapeHtml(email);
  const safeRole = escapeHtml(roleLabel(role));
  const reportingDetails = reportingPerson ? `${reportingPerson.name} (${roleLabel(reportingPerson.role)})${reportingPerson.email ? ` · ${reportingPerson.email}` : ''}` : 'Not assigned';
  const safeReportingPerson = escapeHtml(reportingDetails);
  const safePasswordSetupUrl = escapeHtml(passwordSetupUrl);
  const logoUrl = `${env.webUrl}/logo-dark-full.png`;
  const text = [
    `Welcome to Skydecor Task Management, ${name}.`,
    '',
    `Name: ${name}`,
    `Email: ${email}`,
    `Account type: ${roleLabel(role)}`,
    `Reporting person: ${reportingDetails}`,
    '',
    `Sign in: ${env.webUrl}/auth/sign-in`,
    `Set or change your password securely: ${passwordSetupUrl}`,
    '',
    'Security notice: Your password is never sent by email. Use the secure link to request a verification code and choose a personal password. Do not share passwords or verification codes with anyone.',
  ].join('\n');

  return {
    text,
    html: `<!doctype html><html lang="en"><body style="margin:0;padding:0;background:#f3f6fa;font-family:Arial,Helvetica,sans-serif;color:#253342;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f3f6fa;padding:32px 12px;"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 4px 20px rgba(20,44,68,.08);"><tr><td style="padding:30px 36px 24px;background:#253342;text-align:center;"><img src="${logoUrl}" width="190" alt="Skydecor" style="display:block;max-width:190px;height:auto;margin:0 auto;" /></td></tr><tr><td style="padding:34px 36px 24px;"><p style="margin:0 0 8px;color:#1683df;font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;">Welcome aboard</p><h1 style="margin:0 0 14px;font-size:26px;line-height:1.25;color:#253342;">Welcome to Skydecor, ${safeName}</h1><p style="margin:0;color:#526170;font-size:16px;line-height:1.6;">Your Skydecor Task Management account has been created. Below are your account details and reporting contact.</p></td></tr><tr><td style="padding:0 36px 28px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #dfe7ef;border-radius:10px;overflow:hidden;"><tr><td style="padding:12px 16px;background:#f8fafc;color:#6c7a89;font-size:13px;width:42%;">Name</td><td style="padding:12px 16px;font-size:14px;font-weight:600;">${safeName}</td></tr><tr><td style="padding:12px 16px;background:#f8fafc;color:#6c7a89;font-size:13px;">Email</td><td style="padding:12px 16px;font-size:14px;font-weight:600;">${safeEmail}</td></tr><tr><td style="padding:12px 16px;background:#f8fafc;color:#6c7a89;font-size:13px;">Account type</td><td style="padding:12px 16px;font-size:14px;font-weight:600;">${safeRole}</td></tr><tr><td style="padding:12px 16px;background:#f8fafc;color:#6c7a89;font-size:13px;">Reporting person</td><td style="padding:12px 16px;font-size:14px;font-weight:600;">${safeReportingPerson}</td></tr></table></td></tr><tr><td style="padding:0 36px 28px;text-align:center;"><a href="${safePasswordSetupUrl}" style="display:inline-block;padding:13px 22px;background:#1683df;border-radius:7px;color:#fff;font-size:15px;font-weight:700;text-decoration:none;">Set or change password</a></td></tr><tr><td style="padding:0 36px 34px;"><div style="padding:14px 16px;background:#fff7e7;border-left:4px solid #f7b731;border-radius:4px;color:#6b571a;font-size:13px;line-height:1.55;"><strong>Security notice:</strong> Your password is never sent by email. Use the button above to request a verification code and choose a personal password. Do not share passwords or verification codes with anyone.</div></td></tr><tr><td style="padding:20px 36px;background:#f8fafc;color:#748190;font-size:12px;line-height:1.5;text-align:center;">This is an automated Skydecor Task Management email. If you were not expecting this account, contact your administrator.</td></tr></table></td></tr></table></body></html>`,
  };
}

function mailTransporter() {
  if (!env.email.enabled) return null;
  transporter ||= nodemailer.createTransport({
    host: env.email.host,
    port: env.email.port,
    secure: env.email.secure,
    auth: { user: env.email.user, pass: env.email.pass },
    connectionTimeout: env.email.connectionTimeout,
    socketTimeout: env.email.socketTimeout,
  });
  return transporter;
}

export async function sendPasswordResetOtp(email, code, mailer = mailTransporter()) {
  if (!mailer) return false;

  try {
    await mailer.sendMail({
      from: env.email.from,
      to: email,
      subject: 'Your password reset code',
      text: `Your Task Management password reset code is ${code}. It expires in 10 minutes. If you did not request this, you can ignore this email.`,
    });
    return true;
  } catch {
    return false;
  }
}

function emailKey(idempotencyKey, userId) {
  return idempotencyKey ? `${idempotencyKey}:email:${userId}` : undefined;
}

function nextRetryAt(attempts, now) {
  return new Date(now.getTime() + EMAIL_RETRY_BASE_MS * (2 ** Math.max(0, attempts - 1)));
}

async function createEmailDelivery(user, { title, body, metadata, idempotencyKey }) {
  const idempotency = emailKey(idempotencyKey, user._id);
  const document = {
    user: user._id,
    channel: 'email',
    title,
    body,
    status: 'pending',
    metadata,
    idempotencyKey: idempotency,
  };
  if (!idempotency) return Notification.create(document);

  return Notification.findOneAndUpdate(
    { user: user._id, idempotencyKey: idempotency },
    { $setOnInsert: document },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  );
}

async function deliverEmail(delivery, user, mailer, now = new Date()) {
  const claimed = await Notification.findOneAndUpdate(
    {
      _id: delivery._id,
      channel: 'email',
      status: { $in: ['pending', 'failed'] },
      deliveryAttempts: { $lt: MAX_EMAIL_ATTEMPTS },
      $or: [{ nextAttemptAt: { $exists: false } }, { nextAttemptAt: { $lte: now } }],
    },
    { $set: { status: 'processing', lastAttemptAt: now }, $inc: { deliveryAttempts: 1 } },
    { returnDocument: 'after' },
  );
  if (!claimed) return false;

  try {
    const welcomeEmail = claimed.metadata?.template === 'welcome'
      ? buildWelcomeEmail({ name: claimed.metadata.name || user.name, email: user.email, role: claimed.metadata.role, reportingPerson: claimed.metadata.reportingPerson, passwordSetupUrl: claimed.metadata.passwordSetupUrl })
      : null;
    await mailer.sendMail({
      from: env.email.from,
      to: user.email,
      subject: claimed.title,
      text: welcomeEmail?.text || `${claimed.title}\n\n${claimed.body}\n\nOpen Task Management to view the latest details.`,
      ...(welcomeEmail ? { html: welcomeEmail.html } : {}),
    });
    await Notification.updateOne(
      { _id: claimed._id, status: 'processing' },
      { $set: { status: 'sent', sentAt: now }, $unset: { nextAttemptAt: 1, failureCode: 1 } },
    );
    return true;
  } catch (error) {
    const attempts = claimed.deliveryAttempts || 1;
    const update = {
      status: 'failed',
      failedAt: now,
      failureCode: String(error?.code || 'SMTP_SEND_FAILED').slice(0, 100),
    };
    if (attempts < MAX_EMAIL_ATTEMPTS) update.nextAttemptAt = nextRetryAt(attempts, now);
    await Notification.updateOne({ _id: claimed._id, status: 'processing' }, { $set: update });
    return false;
  }
}

export async function queueWelcomeEmail(user, reportingPersonId, mailer = mailTransporter(), options = {}) {
  if (!mailer || !user?.email) return false;

  const reportingPerson = reportingPersonId
    ? await User.findById(reportingPersonId).select('name email role')
    : null;

  const delivery = await createEmailDelivery(user, {
    title: 'Welcome to Skydecor Task Management',
    body: 'Your account is ready. Set your personal password using the secure link in this email.',
    metadata: {
      template: 'welcome',
      name: user.name,
      role: user.role,
      reportingPerson: reportingPerson ? { name: reportingPerson.name, email: reportingPerson.email, role: reportingPerson.role } : null,
      passwordSetupUrl: `${env.webUrl}/auth/reset-pass?email=${encodeURIComponent(user.email)}`,
    },
    idempotencyKey: options.idempotencyKey || `user-welcome:${user._id}`,
  });

  if (!options.queueOnly && delivery.status !== 'sent') void deliverEmail(delivery, user, mailer).catch(() => {});
  return true;
}

export async function sendEmailNotifications(ids, payload, mailer = mailTransporter()) {
  if (!mailer) return;
  const users = await User.find({ _id: { $in: ids }, status: 'active' }).select('email');
  await Promise.all(users.filter((user) => user.email).map(async (user) => {
    const delivery = await createEmailDelivery(user, payload);
    if (delivery.status === 'sent') return;
    await deliverEmail(delivery, user, mailer);
  }));
}

export async function retryEmailNotifications(mailer = mailTransporter(), now = new Date()) {
  if (!mailer || mongoose.connection.readyState !== 1) return 0;
  const staleBefore = new Date(now.getTime() - EMAIL_PROCESSING_TIMEOUT_MS);
  await Notification.updateMany(
    { channel: 'email', status: 'processing', lastAttemptAt: { $lt: staleBefore } },
    { $set: { status: 'failed', nextAttemptAt: now, failureCode: 'SMTP_ATTEMPT_INTERRUPTED' } },
  );
  const deliveries = await Notification.find({
    channel: 'email',
    status: { $in: ['pending', 'failed'] },
    deliveryAttempts: { $lt: MAX_EMAIL_ATTEMPTS },
    $or: [{ nextAttemptAt: { $exists: false } }, { nextAttemptAt: { $lte: now } }],
  }).sort({ createdAt: 1 }).limit(100).lean();
  if (!deliveries.length) return 0;

  const users = await User.find({ _id: { $in: deliveries.map((delivery) => delivery.user) }, status: 'active' }).select('email');
  const usersById = new Map(users.filter((user) => user.email).map((user) => [String(user._id), user]));
  const outcomes = await Promise.all(deliveries.map((delivery) => {
    const user = usersById.get(String(delivery.user));
    return user ? deliverEmail(delivery, user, mailer, now) : Promise.resolve(false);
  }));
  return outcomes.filter(Boolean).length;
}

export function startEmailRetryWorker() {
  if (!env.email.enabled) return null;
  const run = () => retryEmailNotifications().catch(() => {});
  run();
  const timer = setInterval(run, EMAIL_RETRY_BASE_MS);
  timer.unref();
  return timer;
}

export async function notifyUsers(userIds, { title, body, metadata, idempotencyKey } = {}) {
  const ids = [...new Set((userIds || []).map((id) => id?._id || id).filter(Boolean).map(String))];
  if (!ids.length || mongoose.connection.readyState !== 1) return;

  if (idempotencyKey) {
    await Promise.all(ids.map((user) => Notification.updateOne(
      { user, idempotencyKey: `${idempotencyKey}:in-app:${user}` },
      {
        $setOnInsert: {
          user,
          channel: 'in-app',
          title,
          body,
          status: 'sent',
          metadata,
          idempotencyKey: `${idempotencyKey}:in-app:${user}`,
        },
      },
      { upsert: true },
    )));
  } else {
    await Notification.insertMany(
      ids.map((user) => ({ user, channel: 'in-app', title, body, status: 'sent', metadata })),
      { ordered: false },
    );
  }

  await sendEmailNotifications(ids, { title, body, metadata, idempotencyKey }).catch(() => {});
}
