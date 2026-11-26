import { Meeting, MEETING_TYPES } from '../models/meeting.model.js';
import { User } from '../models/user.model.js';
import { notifyUsers } from '../services/notification.service.js';
import { signAttachmentUrls, trustedAttachment } from '../services/upload.service.js';

const ADMIN_ROLES = ['superadmin', 'admin'];
const ACTIVE_STATUSES = ['SCHEDULED', 'RESCHEDULED'];

function canManageAllMeetings(user) {
  return ADMIN_ROLES.includes(user.role);
}

function participantFilterFor(user) {
  if (canManageAllMeetings(user)) return { status: 'active', role: { $ne: 'superadmin' } };
  if (user.role === 'manager') return { status: 'active', role: 'team-lead', manager: user._id };
  if (user.role === 'team-lead') return { status: 'active', manager: user._id, role: { $nin: ['superadmin', 'admin', 'manager', 'team-lead'] } };
  return null;
}

async function meetingQueryFor(user, extra = {}) {
  if (canManageAllMeetings(user)) return extra;

  if (!['manager', 'team-lead'].includes(user.role)) {
    return { $and: [extra, { $or: [{ organizer: user._id }, { attendees: user._id }] }] };
  }

  const reports = await User.find(participantFilterFor(user)).select('_id').limit(1000);
  const reportIds = reports.map((report) => report._id);
  const members = user.role === 'manager'
    ? await User.find({ status: 'active', manager: { $in: reportIds }, role: { $nin: ['superadmin', 'admin', 'manager', 'team-lead'] } }).select('_id').limit(1000)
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
  const data = typeof meeting.toObject === 'function' ? meeting.toObject() : meeting;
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

export async function getMeeting(req, res) {
  const meeting = await findMeeting(req.user, req.params.id);
  if (!meeting) return res.status(404).json({ error: { message: 'Meeting not found' } });
  return res.json({ data: await meetingData(meeting) });
}

export async function createMeeting(req, res) {
  const title = String(req.body.title || '').trim();
  const startAt = cleanDate(req.body.startAt);
  const durationMinutes = cleanDuration(req.body.durationMinutes);
  if (!title || !startAt || startAt <= new Date() || !durationMinutes) {
    return res.status(400).json({ error: { message: 'Add a title, future meeting time, and duration from 15 to 480 minutes' } });
  }

  const attendees = await validAttendees(req.user, cleanAttendeeIds(req.body.attendees));
  if (!attendees) return res.status(400).json({ error: { message: 'You can invite only active users in your team' } });

  const meeting = new Meeting({
    title,
    agenda: String(req.body.agenda || '').trim(),
    meetingType: MEETING_TYPES.includes(req.body.meetingType) ? req.body.meetingType : 'in-person',
    location: String(req.body.location || '').trim(),
    externalAttendee: String(req.body.externalAttendee || '').trim(),
    organizer: req.user._id,
    attendees,
    startAt,
    timezone: String(req.body.timezone || req.user.timezone || 'UTC').trim(),
    durationMinutes,
    followUpOf: req.followUpOf,
    history: [{ action: 'Scheduled', actor: req.user._id }],
  });
  await meeting.save();
  await notifyUsers(activeRecipients(meeting, req.user._id), {
    title: 'Meeting scheduled',
    body: `${meeting.title} on ${meeting.startAt.toLocaleString()}`,
    metadata: meetingMetadata('meeting.scheduled', meeting._id, req.user),
  });
  return res.status(201).json({ data: await meetingData(meeting) });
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
  await meeting.save();
  await notifyUsers(activeRecipients(meeting, req.user._id), {
    title: 'Meeting rescheduled',
    body: `${meeting.title} is now on ${meeting.startAt.toLocaleString()}`,
    metadata: meetingMetadata('meeting.rescheduled', meeting._id, req.user),
  });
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
  await meeting.save();
  await notifyUsers([...new Set([...activeRecipients(meeting, req.user._id), ...removed])], {
    title: editingAttendees ? 'Meeting attendees updated' : 'Meeting details updated',
    body: meeting.title,
    metadata: meetingMetadata(editingAttendees ? 'meeting.attendees.updated' : 'meeting.updated', meeting._id, req.user),
  });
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
  await meeting.save();
  await notifyUsers(activeRecipients(meeting, req.user._id), {
    title: 'Meeting cancelled',
    body: meeting.title,
    metadata: meetingMetadata('meeting.cancelled', meeting._id, req.user),
  });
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
  await meeting.save();
  await notifyUsers(activeRecipients(meeting, req.user._id), {
    title: 'Meeting completed',
    body: meeting.title,
    metadata: meetingMetadata('meeting.completed', meeting._id, req.user),
  });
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
  await meeting.save();
  await notifyUsers(activeRecipients(meeting, req.user._id), {
    title: 'Meeting note added',
    body: meeting.title,
    metadata: meetingMetadata('meeting.note', meeting._id, req.user),
  });
  return res.status(201).json({ data: await meetingData(meeting) });
}

export async function scheduleFollowUp(req, res) {
  const source = await findMeeting(req.user, req.params.id);
  if (!source) return res.status(404).json({ error: { message: 'Meeting not found' } });
  if (!canChangeMeeting(req.user, source)) return res.status(403).json({ error: { message: 'Only the organizer can schedule a follow-up' } });
  if (source.status !== 'COMPLETED') return res.status(409).json({ error: { message: 'Complete this meeting before scheduling a follow-up' } });

  req.body = {
    ...req.body,
    title: req.body.title || `Follow-up: ${source.title}`,
    attendees: req.body.attendees || source.attendees.map(String),
    externalAttendee: req.body.externalAttendee || source.externalAttendee,
    agenda: req.body.agenda || source.agenda,
  };
  req.followUpOf = source._id;
  await createMeeting(req, res);
}
