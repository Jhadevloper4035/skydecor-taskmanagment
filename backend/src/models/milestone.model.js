import mongoose from 'mongoose';
import { addNotificationOutbox } from './notification-outbox.js';

const milestoneSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true },
    dueDate: Date,
    status: { type: String, enum: ['planned', 'active', 'review', 'completed', 'cancelled'], default: 'planned' },
    submittedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    submittedAt: Date,
    reviewVersion: mongoose.Schema.Types.ObjectId,
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    approvedAt: Date,
    reviewRejections: [{
      comment: { type: String, required: true, trim: true, maxlength: 2000 },
      rejectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
      rejectedAt: { type: Date, default: Date.now },
    }],
  },
  { timestamps: true },
);

milestoneSchema.index({ project: 1, dueDate: 1 });
addNotificationOutbox(milestoneSchema);

export const Milestone = mongoose.model('Milestone', milestoneSchema);
