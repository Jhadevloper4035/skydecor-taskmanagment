import mongoose from 'mongoose';

const { ObjectId, Mixed } = mongoose.Schema.Types;

const notificationSchema = new mongoose.Schema(
  {
    user: {
      type: ObjectId,
      ref: 'User',
      required: true,
    },
    channel: {
      type: String,
      enum: ['in-app', 'push', 'whatsapp', 'sms', 'email'],
      required: true,
    },
    recipientEmail: { type: String, trim: true, maxlength: 254 },
    title: {
      type: String,
      trim: true,
    },
    body: {
      type: String,
      trim: true,
    },
    status: {
      type: String,
      enum: ['pending', 'processing', 'sent', 'delivered', 'read', 'failed', 'cancelled'],
      default: 'pending',
    },
    idempotencyKey: {
      type: String,
      trim: true,
      index: true,
    },
    scheduledFor: Date,
    deliveryAttempts: {
      type: Number,
      default: 0,
      min: 0,
    },
    lastAttemptAt: Date,
    nextAttemptAt: Date,
    sentAt: Date,
    failedAt: Date,
    failureCode: {
      type: String,
      trim: true,
      maxlength: 100,
    },
    readAt: Date,
    metadata: Mixed,
  },
  { timestamps: true },
);

notificationSchema.index(
  { user: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
);

export const Notification = mongoose.models.Notification || mongoose.model('Notification', notificationSchema);
