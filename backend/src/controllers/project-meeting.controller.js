import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { Project } from '../models/project.model.js';
import { Meeting } from '../models/meeting.model.js';
import { User } from '../models/user.model.js';
import { recordAudit } from '../services/audit.service.js';
import { env } from '../config/env.js';

async function accessibleProject(user, projectId, write = false) {
  if (!mongoose.isValidObjectId(projectId)) return null;
  if (write && ['admin', 'superadmin'].includes(user.role)) return null;
  const filter = { _id: projectId, status: 'active' };
  if (!['admin', 'superadmin'].includes(user.role)) filter.$or = [{ owner: user._id }, { members: user._id }, ...(!write ? [{ viewers: user._id }] : [])];
  return Project.findOne(filter);
}

async function projectRecipients(project) {
  const ids = [...new Set([project.owner, ...(project.members || []), ...(project.viewers || [])].map(String))];
  const users = await User.find({ _id: { $in: ids }, status: 'active' }).select('_id');
  return users.map((user) => user._id);
}

function meetLink(value) {
  if (typeof value !== 'string' || value.length > 300) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' && url.hostname === 'meet.google.com' && !url.username && !url.password && url.pathname !== '/' ? url.toString() : null;
  } catch { return null; }
}

function event(project, actor, type, title, body, recipients) {
  return { recipients, title, body, metadata: { type, projectId: project._id, fromName: actor.name || 'Project member', fromRole: actor.role } };
}

export async function listProjectMeetings(req, res) {
  const project = await accessibleProject(req.user, req.params.id);
  if (!project) return res.status(404).json({ error: { message: 'Project not found' } });
  const page = Number(req.query.page ?? 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000) return res.status(400).json({ error: { message: 'Invalid page' } });
  const filter = { project: project._id };
  const [items, total] = await Promise.all([
    Meeting.find(filter).select('title startAt durationMinutes status organizer meetingType location').populate('organizer', 'name').sort({ startAt: -1, _id: -1 }).skip((page - 1) * 20).limit(20).lean(),
    Meeting.countDocuments(filter),
  ]);
  return res.json({ data: items, meta: { page, limit: 20, total } });
}

export async function listUpcomingProjectMeetings(req, res) {
  const page = Number(req.query.page ?? 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000) return res.status(400).json({ error: { message: 'Invalid page' } });
  if (req.query.scope !== undefined && req.query.scope !== 'all') return res.status(400).json({ error: { message: 'Invalid meeting scope' } });
  if (req.query.scope === 'all' && !['admin', 'superadmin'].includes(req.user.role)) return res.status(403).json({ error: { message: 'Forbidden' } });
  const allMeetings = req.query.scope === 'all';
  const userId = new mongoose.Types.ObjectId(req.user._id);
  const projectAccess = ['admin', 'superadmin'].includes(req.user.role) ? { 'projectInfo.status': 'active' } : {
    'projectInfo.status': 'active',
    $or: [{ 'projectInfo.owner': userId }, { 'projectInfo.members': userId }, { 'projectInfo.viewers': userId }],
  };
  const [result] = await Meeting.aggregate([
    { $match: { project: { $ne: null }, ...(!allMeetings && { status: { $in: ['SCHEDULED', 'RESCHEDULED'] }, startAt: { $gte: new Date() } }) } },
    { $lookup: { from: Project.collection.name, localField: 'project', foreignField: '_id', as: 'projectInfo' } },
    { $unwind: '$projectInfo' },
    { $match: projectAccess },
    { $sort: { startAt: allMeetings ? -1 : 1, _id: 1 } },
    { $facet: {
      items: [{ $skip: (page - 1) * 20 }, { $limit: 20 }, { $project: { title: 1, startAt: 1, durationMinutes: 1, status: 1, meetingType: 1, 'projectInfo._id': 1, 'projectInfo.name': 1, 'projectInfo.code': 1 } }],
      count: [{ $count: 'total' }],
    } },
  ]);
  return res.json({ data: result.items, meta: { page, limit: 20, total: result.count[0]?.total || 0 } });
}

export async function getProjectMeeting(req, res) {
  const project = await accessibleProject(req.user, req.params.id);
  if (!project || !mongoose.isValidObjectId(req.params.meetingId)) return res.status(404).json({ error: { message: 'Meeting not found' } });
  const meeting = await Meeting.findOne({ _id: req.params.meetingId, project: project._id }).select('-notificationOutbox').populate('organizer minutes.createdBy', 'name role');
  if (!meeting) return res.status(404).json({ error: { message: 'Meeting not found' } });
  return res.json({ data: meeting });
}

export async function createProjectMeeting(req, res) {
  const project = await accessibleProject(req.user, req.params.id, true);
  if (!project) return res.status(404).json({ error: { message: 'Project not found or you cannot schedule meetings' } });
  const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
  const agenda = typeof req.body.agenda === 'string' ? req.body.agenda.trim() : '';
  const startAt = new Date(req.body.startAt);
  const duration = Number(req.body.durationMinutes);
  const meetingType = req.body.meetingType ?? 'online';
  if (!['online', 'in-person'].includes(meetingType)) return res.status(400).json({ error: { message: 'Choose an online or in-person meeting' } });
  const location = meetingType === 'online' ? meetLink(req.body.location) : typeof req.body.location === 'string' ? req.body.location.trim() : '';
  if (!title || title.length > 160 || agenda.length > 2000 || Number.isNaN(startAt.getTime()) || startAt <= new Date() || !Number.isInteger(duration) || duration < 15 || duration > 480 || !location || location.length > 300) return res.status(400).json({ error: { message: meetingType === 'online' ? 'Enter a title, future date, duration and valid Google Meet link' : 'Enter a title, future date, duration and meeting place' } });
  const recipients = await projectRecipients(project);
  const meeting = new Meeting({ project: project._id, title, agenda, location, startAt, durationMinutes: duration, meetingType, organizer: req.user._id, attendees: recipients.filter((id) => String(id) !== String(req.user._id)), timezone: req.user.timezone || 'UTC', reminderVersion: randomUUID(), history: [{ action: 'Scheduled', actor: req.user._id }] });
  const locationLabel = meetingType === 'online' ? 'Google Meet' : 'Place';
  meeting.notificationOutbox.push({ ...event(project, req.user, 'project.meeting.scheduled', 'Project meeting scheduled', `A meeting has been scheduled for ${project.name}. Open the project for details.`, recipients), emailBody: `${project.name} (${project.code}): ${title}\nTime (UTC): ${startAt.toISOString()}\n${locationLabel}: ${location}\nProject: ${env.webUrl}/projects/${project._id}` });
  await meeting.save();
  await recordAudit('meeting', meeting._id, 'created', req.user._id);
  return res.status(201).json({ data: { _id: meeting._id } });
}

export async function completeProjectMeeting(req, res) {
  const project = await accessibleProject(req.user, req.params.id, true);
  if (!project || !mongoose.isValidObjectId(req.params.meetingId)) return res.status(404).json({ error: { message: 'Meeting not found' } });
  const recipients = await projectRecipients(project);
  const organizerFilter = String(project.owner) === String(req.user._id) ? {} : { organizer: req.user._id };
  const updated = await Meeting.findOneAndUpdate({ _id: req.params.meetingId, project: project._id, ...organizerFilter, status: { $in: ['SCHEDULED', 'RESCHEDULED'] } }, { $set: { status: 'COMPLETED', completedAt: new Date(), completedBy: req.user._id }, $push: { history: { action: 'Completed', actor: req.user._id }, notificationOutbox: event(project, req.user, 'project.meeting.completed', 'Project meeting completed', `A meeting in ${project.name} was completed. Open the project to view its minutes.`, recipients) } }, { returnDocument: 'after' });
  if (!updated) return res.status(409).json({ error: { message: 'Only the organizer or project owner can complete an active meeting' } });
  await recordAudit('meeting', updated._id, 'completed', req.user._id);
  return res.json({ data: { status: updated.status } });
}

export async function changeProjectMeetingSchedule(req, res) {
  if (!['cancel', 'reschedule'].includes(req.params.action)) return res.status(404).json({ error: { message: 'Action not found' } });
  const project = await accessibleProject(req.user, req.params.id, true);
  if (!project || !mongoose.isValidObjectId(req.params.meetingId)) return res.status(404).json({ error: { message: 'Meeting not found' } });
  const cancel = req.params.action === 'cancel';
  const startAt = cancel ? null : new Date(req.body.startAt);
  const duration = Number(req.body.durationMinutes);
  const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : '';
  if (reason.length > 500 || (!cancel && (Number.isNaN(startAt.getTime()) || startAt <= new Date() || !Number.isInteger(duration) || duration < 15 || duration > 480))) {
    return res.status(400).json({ error: { message: 'Enter a valid future time, duration, and reason of up to 500 characters' } });
  }
  const recipients = await projectRecipients(project);
  const organizerFilter = String(project.owner) === String(req.user._id) ? {} : { organizer: req.user._id };
  const title = cancel ? 'Project meeting cancelled' : 'Project meeting rescheduled';
  const body = cancel ? `A meeting in ${project.name} was cancelled. Open the project for details.` : `A meeting in ${project.name} was rescheduled to ${startAt.toISOString()}. Open the project for details.`;
  const notification = event(project, req.user, cancel ? 'project.meeting.cancelled' : 'project.meeting.rescheduled', title, body, recipients);
  notification.emailBody = `${body}\nProject: ${env.webUrl}/projects/${project._id}`;
  const changes = cancel
    ? { status: 'CANCELLED', cancelledAt: new Date(), cancelledBy: req.user._id, cancelReason: reason }
    : { status: 'RESCHEDULED', startAt, durationMinutes: duration, reminderVersion: randomUUID() };
  const update = { $set: changes, $push: { history: { action: cancel ? 'Cancelled' : 'Rescheduled', details: cancel ? reason : `Rescheduled to ${startAt.toISOString()}${reason ? `. ${reason}` : ''}`, actor: req.user._id }, notificationOutbox: notification } };
  if (!cancel) update.$unset = { reminderSentAt: 1 };
  const updated = await Meeting.findOneAndUpdate({ _id: req.params.meetingId, project: project._id, ...organizerFilter, status: { $in: ['SCHEDULED', 'RESCHEDULED'] } }, update, { returnDocument: 'after', runValidators: true });
  if (!updated) return res.status(409).json({ error: { message: 'Only the organizer or project owner can change an active meeting' } });
  await recordAudit('meeting', updated._id, cancel ? 'cancelled' : 'rescheduled', req.user._id);
  return res.json({ data: { status: updated.status } });
}

export async function addProjectMeetingMinutes(req, res) {
  const project = await accessibleProject(req.user, req.params.id, true);
  if (!project || !mongoose.isValidObjectId(req.params.meetingId)) return res.status(404).json({ error: { message: 'Meeting not found' } });
  const text = typeof req.body.text === 'string' ? req.body.text.trim() : '';
  if (!text || text.length > 4000) return res.status(400).json({ error: { message: 'Enter minutes of up to 4,000 characters' } });
  const recipients = await projectRecipients(project);
  const notification = event(project, req.user, 'project.meeting.minutes', 'Meeting minutes added', `New meeting minutes are available in ${project.name}. Open the project to view them.`, recipients);
  notification.emailBody = `${notification.body}\nProject: ${env.webUrl}/projects/${project._id}`;
  const updated = await Meeting.findOneAndUpdate({ _id: req.params.meetingId, project: project._id, status: 'COMPLETED' }, { $push: { minutes: { text, createdBy: req.user._id, createdAt: new Date() }, notificationOutbox: notification } }, { returnDocument: 'after', runValidators: true });
  if (!updated) return res.status(409).json({ error: { message: 'Complete the meeting before adding minutes' } });
  await recordAudit('meeting', updated._id, 'minutes-added', req.user._id);
  return res.status(201).json({ data: { message: 'Minutes added' } });
}
