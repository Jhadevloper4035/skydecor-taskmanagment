import mongoose from 'mongoose';

export const TODO_STATUSES = ['Pending', 'In-Progress', 'Completed'];
export const TODO_PRIORITIES = ['Low', 'Medium', 'High'];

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

const todoSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
    },
    dueDate: Date,
    attachments: [attachmentSchema],
    status: {
      type: String,
      enum: TODO_STATUSES,
      default: 'Pending',
    },
    priority: {
      type: String,
      enum: TODO_PRIORITIES,
      default: 'Medium',
    },
    assignedTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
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
  },
  { timestamps: true },
);

export const Todo = mongoose.model('Todo', todoSchema);
