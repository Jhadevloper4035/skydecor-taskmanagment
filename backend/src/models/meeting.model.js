import mongoose from 'mongoose';
import { addNotificationOutbox } from './notification-outbox.js';

export const MEETING_STATUSES = ['SCHEDULED', 'RESCHEDULED', 'COMPLETED', 'CANCELLED'];
export const MEETING_TYPES = ['phone', 'online', 'in-person'];

const attachmentSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    contentType: String,
    originalName: String,
    size: Number,
    checksum: String,
  },
  { _id: false },
);

const meetingNoteSchema = new mongoose.Schema(
  {
    text: { type: String, required: true, trim: true, maxlength: 2000 },
    attachments: [attachmentSchema],
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
);

const meetingHistorySchema = new mongoose.Schema(
  {
    action: { type: String, required: true, trim: true },
    details: { type: String, trim: true, maxlength: 2000 },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
);

const meetingSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 160 },
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', index: true },
    agenda: { type: String, trim: true, maxlength: 2000 },
    meetingType: { type: String, enum: MEETING_TYPES, default: 'in-person' },
    location: { type: String, trim: true, maxlength: 300 },
    externalAttendee: { type: String, trim: true, maxlength: 160 },
    organizer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    attendees: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    startAt: { type: Date, required: true },
    timezone: { type: String, default: 'UTC', trim: true },
    durationMinutes: { type: Number, default: 30, min: 15, max: 480 },
    status: { type: String, enum: MEETING_STATUSES, default: 'SCHEDULED' },
    notes: [meetingNoteSchema],
    history: [meetingHistorySchema],
    minutes: [{ text: { type: String, required: true, trim: true, maxlength: 4000 }, createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, createdAt: { type: Date, default: Date.now } }],
    completedAt: Date,
    completedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    cancelledAt: Date,
    cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    cancelReason: { type: String, trim: true, maxlength: 500 },
    followUpOf: { type: mongoose.Schema.Types.ObjectId, ref: 'Meeting' },
    reminderSentAt: Date,
    reminderVersion: String,
  },
  { timestamps: true },
);

meetingSchema.index({ organizer: 1, startAt: 1 });
addNotificationOutbox(meetingSchema);
meetingSchema.index({ attendees: 1, startAt: 1 });
meetingSchema.index({ status: 1, startAt: 1, reminderSentAt: 1 });

export const Meeting = mongoose.models.Meeting || mongoose.model('Meeting', meetingSchema);
