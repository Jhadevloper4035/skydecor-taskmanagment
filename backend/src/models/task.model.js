import { randomInt } from 'node:crypto';
import mongoose from 'mongoose';
import { addNotificationOutbox } from './notification-outbox.js';

export const TASK_PRIORITIES = ['Critical', 'High', 'Medium', 'Low'];
export const TASK_STATUSES = ['Backlog', 'To Do', 'In Progress', 'Review', 'Testing', 'Blocked', 'Done'];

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

const noteSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    attachments: [attachmentSchema],
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  { timestamps: true },
);

const reviewSubmissionSchema = new mongoose.Schema(
  {
    description: { type: String, required: true, trim: true, maxlength: 2000 },
    attachments: [attachmentSchema],
    submittedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    decision: { type: String, enum: ['pending', 'approved', 'declined'], default: 'pending' },
    decisionComment: { type: String, trim: true, maxlength: 2000 },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    decidedAt: Date,
  },
  { timestamps: { createdAt: 'submittedAt', updatedAt: false } },
);

const assignmentSchema = new mongoose.Schema(
  {
    action: { type: String, enum: ['assigned', 'delegated', 'reassigned'], required: true },
    assignee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    previousAssignee: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    reason: { type: String, trim: true, maxlength: 1000 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

const activitySchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ['created', 'delegated', 'reassigned', 'status-changed', 'submitted-for-review', 'approved', 'rejected', 'restored', 'collaborators-changed', 'access-changed', 'note-added', 'archived'],
      required: true,
    },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    details: { type: String, trim: true, maxlength: 2000 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

const taskSchema = new mongoose.Schema(
  {
    ticketNumber: {
      type: String,
      trim: true,
      uppercase: true,
      unique: true,
      sparse: true,
    },
    creationRequestKey: { type: String, select: false },
    creationRequestHash: { type: String, select: false },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    description: { type: String, trim: true },
    acceptanceCriteria: { type: String, trim: true },
    assignee: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    accountableOwner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      default() {
        return this.assignee;
      },
    },
    collaborators: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    accessUsers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department' },
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project' },
    milestone: { type: mongoose.Schema.Types.ObjectId, ref: 'Milestone' },
    parentTask: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Task',
    },
    assignments: [assignmentSchema],
    activity: [activitySchema],
    priority: {
      type: String,
      enum: TASK_PRIORITIES,
      default: 'Medium',
    },
    status: {
      type: String,
      enum: TASK_STATUSES,
      default: 'To Do',
    },
    dueDate: Date,
    reminderDayFor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    reminderHourFor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    projectEpic: { type: String, trim: true },
    labels: [{ type: String, trim: true }],
    dependenciesBlockers: { type: String, trim: true },
    technicalNotes: { type: String, trim: true },
    attachments: [attachmentSchema],
    notes: [noteSchema],
    reviewSubmissions: [reviewSubmissionSchema],
    estimate: { type: String, trim: true },
    definitionOfDone: { type: String, trim: true },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    completedAt: Date,
    completedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    submittedForReviewAt: Date,
    submittedForReviewBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    approvedAt: Date,
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    reviewRejections: [{
      comment: { type: String, required: true, trim: true, maxlength: 2000 },
      rejectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
      rejectedAt: { type: Date, default: Date.now },
    }],
    archivedAt: Date,
    archivedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    archiveReason: { type: String, trim: true, maxlength: 1000 },
  },
  { timestamps: true, optimisticConcurrency: true },
);

taskSchema.index({ project: 1, milestone: 1, archivedAt: 1 });
taskSchema.index({ createdBy: 1, creationRequestKey: 1 }, { unique: true, partialFilterExpression: { creationRequestKey: { $type: 'string' } } });
taskSchema.index({ archivedAt: 1, dueDate: 1 });
taskSchema.index({ assignee: 1, createdAt: 1, archivedAt: 1 });
addNotificationOutbox(taskSchema);
taskSchema.pre(/^find/, function hideArchivedTasks() {
  if (!this.getOptions().withArchived) this.where({ archivedAt: null });
});

taskSchema.pre('validate', async function assignTicketNumber() {
  if (!this.isNew || this.ticketNumber) return;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const ticketNumber = `T-${randomInt(100000, 1000000)}`;
    if (!(await this.constructor.exists({ ticketNumber }))) {
      this.ticketNumber = ticketNumber;
      return;
    }
  }
});

export const Task = mongoose.model('Task', taskSchema);
