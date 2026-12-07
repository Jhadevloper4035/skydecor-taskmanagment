import mongoose from 'mongoose';
import { Meeting, MEETING_STATUSES, MEETING_TYPES } from '../models/meeting.model.js';
import { User } from '../models/user.model.js';
import { Project } from '../models/project.model.js';
import { addNotificationEvent } from '../models/notification-outbox.js';
import { signAttachmentUrls, trustedAttachment } from '../services/upload.service.js';
import { randomUUID } from 'node:crypto';

const ADMIN_ROLES = ['admin', 'superadmin'];
const ACTIVE_STATUSES = ['SCHEDULED', 'RESCHEDULED'];

function canManageAllMeetings(user) {
  return ADMIN_ROLES.includes(user.role);
}

function participantFilterFor(user) {
  if (canManageAllMeetings(user)) return { status: 'active', role: { $ne: 'admin' } };
  if (user.role === 'manager') return { status: 'active', role: 'team-lead', manager: user._id };
  if (user.role === 'team-lead') return { status: 'active', manager: user._id, role: { $nin: ['admin', 'manager', 'team-lead'] } };
  return null;
}

async function meetingQueryFor(user, extra = {}) {
  extra = { ...extra, project: null };
  if (canManageAllMeetings(user)) return extra;

  if (!['manager', 'team-lead'].includes(user.role)) {
    return { $and: [extra, { $or: [{ organizer: user._id }, { attendees: user._id }] }] };
  }

  const reports = await User.find(participantFilterFor(user)).select('_id').limit(1000);
  const reportIds = reports.map((report) => report._id);
  const members = user.role === 'manager'
    ? await User.find({ status: 'active', manager: { $in: reportIds }, role: { $nin: ['admin', 'manager', 'team-lead'] } }).select('_id').limit(1000)
    : [];
  const participantIds = [user._id, ...reportIds, ...members.map((member) => member._id)];

  return { $and: [extra, { $or: [{ organizer: { $in: participantIds } }, { attendees: { $in: participantIds } }] }] };
}

function meetingMetadata(type, meetingId, actor) {
  return {
    type,
    meetingId,
    fromName: actor.name || actor.email || 'User',
    fromRole: actor.role,
  };
}

function cleanDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function cleanDuration(value) {
  const duration = Number(value || 30);
  return Number.isInteger(duration) && duration >= 15 && duration <= 480 ? duration : null;
}

function cleanAttendeeIds(value) {
  return [...new Set((Array.isArray(value) ? value : []).map(String).filter(Boolean))];
}

function cleanAttachments(value) {
  return (Array.isArray(value) ? value : [])
    .map(trustedAttachment)
    .filter(Boolean)
    .slice(0, 5);
}

async function validAttendees(user, attendeeIds) {
  if (!attendeeIds.length) return [];
  const users = await meetingParticipantsFor(user);
  const selectedUsers = users.filter((person) => attendeeIds.includes(String(person._id)));
  return selectedUsers.length === attendeeIds.length ? selectedUsers.map((person) => person._id) : null;
}

async function meetingParticipantsFor(user) {
  const filter = participantFilterFor(user);
  if (!filter) return [];

  const directReports = await User.find(filter).select('name email role').sort({ name: 1 }).limit(200);
  return directReports;
}

async function populateMeeting(meeting) {
  return meeting.populate([
    { path: 'organizer', select: 'name email role timezone' },
    { path: 'attendees', select: 'name email role timezone' },
    { path: 'notes.createdBy', select: 'name email role' },
    { path: 'completedBy', select: 'name email role' },
    { path: 'cancelledBy', select: 'name email role' },
    { path: 'history.actor', select: 'name email role' },
  ]);
}

async function meetingData(meeting) {
  await populateMeeting(meeting);
  const data = typeof meeting.toObject === 'function' ? meeting.toObject() : { ...meeting };
  delete data.notificationOutbox;
  data.notes = await Promise.all(
    (data.notes || []).map(async (note) => ({
      ...note,
      attachments: await signAttachmentUrls(note.attachments || []),
    })),
  );
  return data;
}

async function findMeeting(user, id) {
  return Meeting.findOne(await meetingQueryFor(user, { _id: id }));
}

function canChangeMeeting(user, meeting) {
  return String(meeting.organizer) === String(user._id);
}

function activeRecipients(meeting, actorId) {
  return [...new Set([...(meeting.attendees || []), meeting.organizer]
    .map((user) => String(user?._id || user))
    .filter((id) => id !== String(actorId)))];
}

export async function listMeetingParticipants(req, res) {
  return res.json({ data: await meetingParticipantsFor(req.user) });
}

export async function monitorMeetings(req, res) {
  if (!ADMIN_ROLES.includes(req.user.role)) return res.status(403).json({ error: { message: 'Forbidden' } });
  const page = Number(req.query.page ?? 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000) return res.status(400).json({ error: { message: 'Invalid page' } });
  const { scope = 'all', status = '', type = '', kind = '', search = '', participant = '', project = '' } = req.query;
  if (!['all', 'upcoming', 'past'].includes(scope) || (status && !MEETING_STATUSES.includes(status)) || (type && !MEETING_TYPES.includes(type)) || (kind && !['project', 'personal'].includes(kind))) {
    return res.status(400).json({ error: { message: 'Invalid meeting filter' } });
  }
  if ([search, participant, project].some((value) => typeof value !== 'string' || value.length > 100)) return res.status(400).json({ error: { message: 'Invalid search' } });
  const literal = (value) => value.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const now = new Date();
  const conditions = [];
  if (scope === 'upcoming') conditions.push({ startAt: { $gte: now }, status: { $in: ACTIVE_STATUSES } });
  if (scope === 'past') conditions.push({ startAt: { $lt: now } });
  if (status) conditions.push({ status });
  if (type) conditions.push({ meetingType: type });
  if (kind === 'project') conditions.push({ project: { $ne: null } });
  if (kind === 'personal') conditions.push({ project: null });
  if (search.trim()) conditions.push({ title: { $regex: literal(search), $options: 'i' } });
  const pipeline = [
    { $match: conditions.length ? { $and: conditions } : {} },
    { $lookup: { from: User.collection.name, localField: 'organizer', foreignField: '_id', as: 'organizer' } },
    { $lookup: { from: User.collection.name, localField: 'attendees', foreignField: '_id', as: 'attendees' } },
    { $lookup: { from: Project.collection.name, localField: 'project', foreignField: '_id', as: 'project' } },
  ];
  if (participant.trim()) pipeline.push({ $match: { $or: [ { 'organizer.name': { $regex: literal(participant), $options: 'i' } }, { 'attendees.name': { $regex: literal(participant), $options: 'i' } } ] } });
  if (project.trim()) pipeline.push({ $match: { $or: [ { 'project.name': { $regex: literal(project), $options: 'i' } }, { 'project.code': { $regex: literal(project), $options: 'i' } } ] } });
  pipeline.push(
    { $sort: { startAt: -1, _id: -1 } },
    { $facet: {
      items: [
        { $skip: (page - 1) * 20 }, { $limit: 20 },
        { $project: { title: 1, startAt: 1, durationMinutes: 1, status: 1, meetingType: 1, 'organizer._id': 1, 'organizer.name': 1, 'organizer.role': 1, 'attendees._id': 1, 'attendees.name': 1, 'attendees.role': 1, 'project._id': 1, 'project.name': 1, 'project.code': 1 } },
        { $set: { organizer: { $arrayElemAt: ['$organizer', 0] }, project: { $arrayElemAt: ['$project', 0] } } },
      ],
      count: [{ $count: 'total' }],
    } },
  );
  const [result] = await Meeting.aggregate(pipeline);
  return res.json({ data: result.items, meta: { page, limit: 20, total: result.count[0]?.total || 0 } });
}

export async function sendMeetingReminder(req, res) {
  if (!ADMIN_ROLES.includes(req.user.role)) return res.status(403).json({ error: { message: 'Forbidden' } });
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: { message: 'Invalid meeting ID' } });
  const now = new Date();
  const meeting = await Meeting.findOne({ _id: req.params.id, status: { $in: ACTIVE_STATUSES }, startAt: { $gt: now } }).select('title project organizer attendees startAt reminderVersion').lean();
  if (!meeting) return res.status(409).json({ error: { message: 'Reminders are available for upcoming scheduled meetings only' } });
  const recipients = [...new Set([meeting.organizer, ...(meeting.attendees || [])].filter(Boolean).map(String))];
  const result = await Meeting.updateOne(
    { _id: meeting._id, status: { $in: ACTIVE_STATUSES }, startAt: { $eq: meeting.startAt, $gt: now }, reminderVersion: meeting.reminderVersion || null },
    { $push: {
      history: { action: 'Reminder requested', actor: req.user._id },
      notificationOutbox: {
        recipients,
        title: 'Meeting reminder',
        body: `${meeting.title} starts at ${meeting.startAt.toISOString()}`,
        metadata: { type: 'meeting.manual-reminder', meetingId: meeting._id, ...(meeting.project && { projectId: meeting.project }), expectedStartAt: meeting.startAt, reminderVersion: meeting.reminderVersion || null, fromName: req.user.name || 'Administrator', fromRole: req.user.role },
      },
    } },
  );
  if (!result.matchedCount) return res.status(409).json({ error: { message: 'The meeting changed; refresh and try again' } });
  return res.status(202).json({ data: { message: 'Reminder queued for meeting participants' } });
}

export async function listMeetings(req, res) {
  const upcomingFilter = req.query.scope === 'upcoming'
    ? { status: { $in: ACTIVE_STATUSES }, startAt: { $gte: new Date() } }
    : {};
  const filter = await meetingQueryFor(req.user, upcomingFilter);
  const meetings = await Meeting.find(filter)
    .populate('organizer attendees', 'name email role timezone')
    .sort({ startAt: 1 })
    .limit(200);
  return res.json({ data: meetings });
}

export async function getMeetingDashboardSummary(req, res) {
  const filter = Meeting.find(await meetingQueryFor(req.user)).cast(Meeting);
  const now = new Date();
  const timezone = req.user.timezone || 'UTC';
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const [result] = await Meeting.aggregate([
    { $match: filter },
    { $facet: {
      upcoming: [
        { $match: { status: { $in: ACTIVE_STATUSES }, startAt: { $gte: now } } },
        { $sort: { startAt: 1, _id: 1 } }, { $limit: 6 },
        { $lookup: { from: User.collection.name, localField: 'organizer', foreignField: '_id', as: 'organizer' } },
        { $unwind: { path: '$organizer', preserveNullAndEmptyArrays: true } },
        { $project: { title: 1, startAt: 1, status: 1, durationMinutes: 1, externalAttendee: 1, 'organizer._id': 1, 'organizer.name': 1, 'organizer.role': 1 } },
      ],
      upcomingCount: [{ $match: { status: { $in: ACTIVE_STATUSES }, startAt: { $gte: now } } }, { $count: 'total' }],
      participants: [
        { $project: { people: { $setUnion: [{ $ifNull: ['$attendees', []] }, ['$organizer']] }, startAt: 1, status: 1 } },
        { $group: { _id: { people: '$people', when: { $cond: [{ $and: [{ $in: ['$status', ACTIVE_STATUSES] }, { $gte: ['$startAt', now] }] }, { $cond: [{ $eq: [{ $dateToString: { date: '$startAt', format: '%Y-%m-%d', timezone } }, today] }, 'today', 'upcoming'] }, 'other'] } }, count: { $sum: 1 } } },
      ],
    } },
  ]);
  return res.json({ data: { upcoming: result.upcoming, upcomingTotal: result.upcomingCount[0]?.total || 0, participants: result.participants } });
}

export async function getMeeting(req, res) {
  const meeting = await findMeeting(req.user, req.params.id);
  if (!meeting) return res.status(404).json({ error: { message: 'Meeting not found' } });
  return res.json({ data: await meetingData(meeting) });
}


export async function rescheduleMeeting(req, res) {
  const meeting = await findMeeting(req.user, req.params.id);
  if (!meeting) return res.status(404).json({ error: { message: 'Meeting not found' } });
  if (!canChangeMeeting(req.user, meeting)) return res.status(403).json({ error: { message: 'Only the organizer can reschedule this meeting' } });
  if (!ACTIVE_STATUSES.includes(meeting.status)) return res.status(409).json({ error: { message: 'Only active meetings can be rescheduled' } });

  const startAt = cleanDate(req.body.startAt);
  const durationMinutes = req.body.durationMinutes === undefined ? meeting.durationMinutes : cleanDuration(req.body.durationMinutes);
  if (!startAt || startAt <= new Date() || !durationMinutes) {
    return res.status(400).json({ error: { message: 'Add a future meeting time and duration from 15 to 480 minutes' } });
  }

  const previousStartAt = meeting.startAt;
  meeting.startAt = startAt;
  meeting.durationMinutes = durationMinutes;
  meeting.status = 'RESCHEDULED';
  meeting.reminderVersion = randomUUID();
  meeting.reminderSentAt = undefined;
  const note = String(req.body.note || '').trim();
  meeting.history.push({
    action: 'Rescheduled',
    details: [
      `From ${new Date(previousStartAt).toISOString()} to ${startAt.toISOString()}`,
      note,
    ].filter(Boolean).join('. '),
    actor: req.user._id,
  });
  addNotificationEvent(meeting, activeRecipients(meeting, req.user._id), {
    title: 'Meeting rescheduled',
    body: `${meeting.title} is now on ${meeting.startAt.toLocaleString()}`,
    metadata: meetingMetadata('meeting.rescheduled', meeting._id, req.user),
  });
  await meeting.save();
  return res.json({ data: await meetingData(meeting) });
}

export async function updateMeetingAttendees(req, res) {
  const meeting = await findMeeting(req.user, req.params.id);
  if (!meeting) return res.status(404).json({ error: { message: 'Meeting not found' } });
  if (!canChangeMeeting(req.user, meeting)) return res.status(403).json({ error: { message: 'Only the organizer can edit this meeting' } });
  if (!ACTIVE_STATUSES.includes(meeting.status)) return res.status(409).json({ error: { message: 'Only active meetings can be updated' } });

  const detailFields = ['title', 'agenda', 'meetingType', 'location', 'externalAttendee'];
  const editingDetails = detailFields.some((field) => Object.hasOwn(req.body, field));
  const editingAttendees = Array.isArray(req.body.attendees);
  if (!editingDetails && !editingAttendees) return res.status(400).json({ error: { message: 'Choose meeting details or attendees to update' } });

  if (editingDetails) {
    const title = Object.hasOwn(req.body, 'title') ? String(req.body.title || '').trim() : meeting.title;
    if (!title) return res.status(400).json({ error: { message: 'Meeting title is required' } });
    if (Object.hasOwn(req.body, 'meetingType') && !MEETING_TYPES.includes(req.body.meetingType)) {
      return res.status(400).json({ error: { message: 'Choose a valid meeting type' } });
    }
    meeting.title = title;
    if (Object.hasOwn(req.body, 'agenda')) meeting.agenda = String(req.body.agenda || '').trim();
    if (Object.hasOwn(req.body, 'meetingType')) meeting.meetingType = req.body.meetingType;
    if (Object.hasOwn(req.body, 'location')) meeting.location = String(req.body.location || '').trim();
    if (Object.hasOwn(req.body, 'externalAttendee')) meeting.externalAttendee = String(req.body.externalAttendee || '').trim();
  }

  const previousAttendeeIds = meeting.attendees.map((attendee) => String(attendee));
  const attendees = editingAttendees ? await validAttendees(req.user, cleanAttendeeIds(req.body.attendees)) : meeting.attendees;
  if (!attendees) return res.status(400).json({ error: { message: 'You can invite only active users in your team' } });

  const attendeeIds = attendees.map((attendee) => String(attendee));
  const added = attendeeIds.filter((id) => !previousAttendeeIds.includes(id));
  const removed = previousAttendeeIds.filter((id) => !attendeeIds.includes(id));
  meeting.attendees = attendees;
  meeting.history.push({
    action: editingAttendees ? 'Meeting updated' : 'Details updated',
    details: [editingDetails && 'Details saved', added.length && `${added.length} added`, removed.length && `${removed.length} removed`].filter(Boolean).join(', ') || 'Details confirmed',
    actor: req.user._id,
  });
  addNotificationEvent(meeting, [...new Set([...activeRecipients(meeting, req.user._id), ...removed])], {
    title: editingAttendees ? 'Meeting attendees updated' : 'Meeting details updated',
    body: meeting.title,
    metadata: meetingMetadata(editingAttendees ? 'meeting.attendees.updated' : 'meeting.updated', meeting._id, req.user),
  });
  await meeting.save();
  return res.json({ data: await meetingData(meeting) });
}

export async function cancelMeeting(req, res) {
  const meeting = await findMeeting(req.user, req.params.id);
  if (!meeting) return res.status(404).json({ error: { message: 'Meeting not found' } });
  if (!canChangeMeeting(req.user, meeting)) return res.status(403).json({ error: { message: 'Only the organizer can cancel this meeting' } });
  if (!ACTIVE_STATUSES.includes(meeting.status)) return res.status(409).json({ error: { message: 'Only active meetings can be cancelled' } });

  meeting.status = 'CANCELLED';
  meeting.cancelledAt = new Date();
  meeting.cancelledBy = req.user._id;
  meeting.cancelReason = String(req.body.reason || '').trim();
  meeting.history.push({ action: 'Cancelled', details: meeting.cancelReason, actor: req.user._id });
  addNotificationEvent(meeting, activeRecipients(meeting, req.user._id), {
    title: 'Meeting cancelled',
    body: meeting.title,
    metadata: meetingMetadata('meeting.cancelled', meeting._id, req.user),
  });
  await meeting.save();
  return res.json({ data: await meetingData(meeting) });
}

export async function completeMeeting(req, res) {
  const meeting = await findMeeting(req.user, req.params.id);
  if (!meeting) return res.status(404).json({ error: { message: 'Meeting not found' } });
  if (!canChangeMeeting(req.user, meeting)) return res.status(403).json({ error: { message: 'Only the organizer can complete this meeting' } });
  if (!ACTIVE_STATUSES.includes(meeting.status)) return res.status(409).json({ error: { message: 'Only active meetings can be completed' } });

  const note = String(req.body.note || '').trim();
  meeting.status = 'COMPLETED';
  meeting.completedAt = new Date();
  meeting.completedBy = req.user._id;
  if (note) meeting.notes.push({ text: note, createdBy: req.user._id });
  meeting.history.push({ action: 'Completed', details: note, actor: req.user._id });
  addNotificationEvent(meeting, activeRecipients(meeting, req.user._id), {
    title: 'Meeting completed',
    body: meeting.title,
    metadata: meetingMetadata('meeting.completed', meeting._id, req.user),
  });
  await meeting.save();
  return res.json({ data: await meetingData(meeting) });
}

export async function addMeetingNote(req, res) {
  const meeting = await findMeeting(req.user, req.params.id);
  if (!meeting) return res.status(404).json({ error: { message: 'Meeting not found' } });
  const text = String(req.body.text || '').trim();
  if (!text) return res.status(400).json({ error: { message: 'Meeting note is required' } });

  const attachments = cleanAttachments(req.body.attachments);
  meeting.notes.push({ text, attachments, createdBy: req.user._id });
  meeting.history.push({ action: 'Note added', details: attachments.length ? `${attachments.length} attachment${attachments.length === 1 ? '' : 's'} added` : '', actor: req.user._id });
  addNotificationEvent(meeting, activeRecipients(meeting, req.user._id), {
    title: 'Meeting note added',
    body: meeting.title,
    metadata: meetingMetadata('meeting.note', meeting._id, req.user),
  });
  await meeting.save();
  return res.status(201).json({ data: await meetingData(meeting) });
}
