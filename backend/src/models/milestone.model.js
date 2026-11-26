import mongoose from 'mongoose';

const milestoneSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true },
    dueDate: Date,
    status: { type: String, enum: ['planned', 'active', 'completed', 'cancelled'], default: 'planned' },
  },
  { timestamps: true },
);

milestoneSchema.index({ project: 1, dueDate: 1 });

export const Milestone = mongoose.model('Milestone', milestoneSchema);
