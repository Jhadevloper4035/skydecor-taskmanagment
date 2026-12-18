import mongoose from 'mongoose';
import nodemailer from 'nodemailer';
import { env } from '../config/env.js';
import { Notification } from '../models/notification.model.js';
import { User } from '../models/user.model.js';
import { Department } from '../models/department.model.js';
import { Meeting } from '../models/meeting.model.js';
import { buildNotificationEmail, buildPasswordResetEmail, buildWelcomeEmail } from './welcome-email.template.js';
import { currentReminderFilter } from './meeting-reminder.service.js';
import { Project } from '../models/project.model.js';
import { Task } from '../models/task.model.js';
import { currentTaskReminderFilter } from './task-reminder.service.js';
import { registerWorker, runMonitoredWorker } from './service-monitor.service.js';
import { canAccessTask } from './task-access.service.js';

const MAX_EMAIL_ATTEMPTS = 5;
const EMAIL_RETRY_BASE_MS = 5 * 60 * 1000;
const EMAIL_PROCESSING_TIMEOUT_MS = 30 * 60 * 1000;

let transporter;

export { buildWelcomeEmail } from './welcome-email.template.js';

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

export async function sendPasswordResetOtp(email, code, mailer = mailTransporter(), userId) {
  if (!mailer) return false;
  let sent = false;
  try {
    await mailer.sendMail({
      from: env.email.from,
      to: email,
      subject: 'Your password reset code',
      ...buildPasswordResetEmail(code),
    });
    sent = true;
  } catch { /* Record only a safe failure code, never the message or verification code. */ }
  if (userId) {
    try {
      const now = new Date();
      await Notification.create({ user: userId, channel: 'email', recipientEmail: email, title: 'Password reset verification', status: sent ? 'sent' : 'failed', deliveryAttempts: 1, lastAttemptAt: now, ...(sent ? { sentAt: now } : { failedAt: now, failureCode: 'SMTP_SEND_FAILED' }), metadata: { type: 'auth.password-reset' } });
    } catch { console.error('Unable to record password reset email result'); }
  }
  return sent;
}

function emailKey(idempotencyKey, userId) {
  return idempotencyKey ? `${idempotencyKey}:email:${userId}` : undefined;
}

function nextRetryAt(attempts, now) {
  return new Date(now.getTime() + EMAIL_RETRY_BASE_MS * (2 ** Math.max(0, attempts - 1)));
}

function notificationEmail(notification) {
  const metadata = notification.metadata || {};
  const type = String(metadata.type || '');
  const category = type.startsWith('task.') ? 'task' : (type.startsWith('meeting.') || type.startsWith('project.meeting.')) ? 'meeting' : type === 'user.reporting-changed' ? 'user' : null;
  if (!category) return null;
  const validId = (value) => /^[a-f\d]{24}$/i.test(String(value || ''));
  let path = '/notifications';
  let actionLabel = 'View update';
  if (category === 'task' && validId(metadata.taskId)) {
    path = `/tasks/${metadata.taskId}`;
    actionLabel = 'View task';
  } else if (category === 'meeting' && validId(metadata.projectId)) {
    path = `/projects/${metadata.projectId}${validId(metadata.meetingId) ? `?meeting=${metadata.meetingId}` : ''}`;
    actionLabel = 'View meeting';
  } else if (category === 'meeting' && validId(metadata.meetingId)) {
    path = `/meetings/${metadata.meetingId}`;
    actionLabel = 'View meeting';
  }
  return buildNotificationEmail({ title: notification.title, body: notification.body, category, actionUrl: `${env.webUrl}${path}`, actionLabel });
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
    { $set: { status: 'processing', lastAttemptAt: now, recipientEmail: user.email }, $inc: { deliveryAttempts: 1 } },
    { returnDocument: 'after' },
  );
  if (!claimed) return false;

  try {
    if ((claimed.metadata?.taskId || String(claimed.metadata?.type || '').startsWith('task.')) && !(await canAccessTask(user, claimed.metadata.taskId))) {
      await Notification.updateOne({ _id: claimed._id, status: 'processing' }, { $set: { status: 'cancelled' }, $unset: { nextAttemptAt: 1, failureCode: 1 } });
      return false;
    }
    if (claimed.metadata?.type === 'task.deadline-reminder') {
      const current = await Task.exists(currentTaskReminderFilter(claimed.metadata.taskId, claimed.metadata));
      if (!current || String(user._id) !== String(claimed.metadata.assigneeId)) {
        await Notification.updateOne({ _id: claimed._id, status: 'processing' }, { $set: { status: 'cancelled' }, $unset: { nextAttemptAt: 1, failureCode: 1 } });
        return false;
      }
    }
    if (claimed.metadata?.projectId && (String(claimed.metadata?.type || '').startsWith('project.') || ['meeting.reminder', 'meeting.manual-reminder'].includes(claimed.metadata.type))) {
      const project = await Project.exists({ _id: claimed.metadata.projectId, status: 'active', $or: [{ owner: user._id }, { members: user._id }, { viewers: user._id }] });
      if (!project) {
        await Notification.updateOne({ _id: claimed._id, status: 'processing' }, { $set: { status: 'cancelled' }, $unset: { nextAttemptAt: 1, failureCode: 1 } });
        return false;
      }
    }
    if (['meeting.reminder', 'meeting.manual-reminder'].includes(claimed.metadata?.type) && claimed.metadata.expectedStartAt) {
      const filter = currentReminderFilter(claimed.metadata.meetingId, claimed.metadata);
      if (claimed.metadata.type === 'meeting.manual-reminder') filter.$or = [{ organizer: user._id }, { attendees: user._id }];
      const active = await Meeting.exists(filter);
      if (!active) {
        await Notification.updateOne({ _id: claimed._id, status: 'processing' }, { $set: { status: 'cancelled' }, $unset: { nextAttemptAt: 1, failureCode: 1 } });
        return false;
      }
    }
    const welcomeEmail = claimed.metadata?.template === 'welcome'
      ? buildWelcomeEmail({ name: claimed.metadata.name || user.name, email: user.email, role: claimed.metadata.role, phone: claimed.metadata.phone, designation: claimed.metadata.designation, department: claimed.metadata.department, timezone: claimed.metadata.timezone, reportingPerson: claimed.metadata.reportingPerson, passwordSetupUrl: `${env.webUrl}/auth/reset-pass?email=${encodeURIComponent(user.email)}` })
      : null;
    const brandedNotification = welcomeEmail ? null : notificationEmail(claimed);
    await mailer.sendMail({
      from: env.email.from,
      to: user.email,
      subject: claimed.title,
      text: welcomeEmail?.text || brandedNotification?.text || `${claimed.title}\n\n${claimed.body}\n\nOpen Task Management to view the latest details.`,
      ...((welcomeEmail || brandedNotification) ? { html: (welcomeEmail || brandedNotification).html, attachments: (welcomeEmail || brandedNotification).attachments } : {}),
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
  const department = user.department ? await Department.findById(user.department).select('name') : null;

  const delivery = await createEmailDelivery(user, {
    title: 'Welcome to Skydecor Task Management',
    body: 'Your account is ready. Set your personal password using the secure link in this email.',
    metadata: {
      template: 'welcome',
      name: user.name,
      role: user.role,
      phone: user.phone,
      designation: user.designation,
      department: department?.name,
      timezone: user.timezone,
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
  const users = await User.find({ _id: { $in: ids }, status: 'active' }).select('email role status');
  await Promise.all(users.filter((user) => user.email).map(async (user) => {
    const delivery = await createEmailDelivery(user, payload);
    if (delivery.status === 'sent') return;
    await deliverEmail(delivery, user, mailer);
  }));
}

export async function queueNotificationDeliveries(userIds, { title, body, emailBody, metadata, idempotencyKey }) {
  const ids = [...new Set(userIds.map((id) => String(id)))];
  if (!ids.length) return;
  await Promise.all(ids.map((user) => Notification.updateOne(
    { user, idempotencyKey: `${idempotencyKey}:in-app:${user}` },
    { $setOnInsert: { user, channel: 'in-app', title, body, status: 'sent', metadata, idempotencyKey: `${idempotencyKey}:in-app:${user}` } },
    { upsert: true },
  )));
  const users = await User.find({ _id: { $in: ids }, status: 'active' }).select('email');
  await Promise.all(users.filter((user) => user.email).map((user) => createEmailDelivery(user, { title, body: emailBody || body, metadata, idempotencyKey })));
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
    'metadata.type': { $ne: 'auth.password-reset' },
    deliveryAttempts: { $lt: MAX_EMAIL_ATTEMPTS },
    failureCode: { $ne: 'RECIPIENT_UNAVAILABLE' },
    $or: [{ nextAttemptAt: { $exists: false } }, { nextAttemptAt: { $lte: now } }],
  }).sort({ createdAt: 1 }).limit(100).lean();
  if (!deliveries.length) return 0;

  const users = await User.find({ _id: { $in: deliveries.map((delivery) => delivery.user) }, status: 'active' }).select('email role status');
  const usersById = new Map(users.filter((user) => typeof user.email === 'string' && user.email.trim()).map((user) => [String(user._id), user]));
  const outcomes = await Promise.all(deliveries.map((delivery) => {
    const user = usersById.get(String(delivery.user));
    if (user) return deliverEmail(delivery, user, mailer, now);
    return Notification.updateOne(
      { _id: delivery._id, channel: 'email', status: { $in: ['pending', 'failed'] }, deliveryAttempts: delivery.deliveryAttempts },
      { $set: { status: 'failed', failedAt: now, failureCode: 'RECIPIENT_UNAVAILABLE' }, $unset: { nextAttemptAt: 1 } },
    ).then(() => false);
  }));
  return outcomes.filter(Boolean).length;
}

export function startEmailRetryWorker() {
  if (!env.email.enabled) return null;
  registerWorker('email retry', EMAIL_RETRY_BASE_MS);
  const run = () => runMonitoredWorker('email retry', retryEmailNotifications).catch(() => {
    console.error('Notification email retry worker failed');
  });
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

  await sendEmailNotifications(ids, { title, body, metadata, idempotencyKey }).catch(() => {
    console.error('Unable to queue or process notification emails');
  });
}
