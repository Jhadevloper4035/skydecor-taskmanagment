import mongoose from 'mongoose';

export function addNotificationOutbox(schema) {
  schema.add({
    notificationOutbox: { type: [{
      _id: { type: mongoose.Schema.Types.ObjectId, auto: true },
      recipients: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
      title: String,
      body: String,
      emailBody: String,
      metadata: mongoose.Schema.Types.Mixed,
    }], default: [] },
  });
  schema.index({ 'notificationOutbox._id': 1 });
  schema.set('toJSON', { transform(_document, result) { delete result.notificationOutbox; return result; } });
}

export function addNotificationEvent(document, recipients, payload) {
  document.notificationOutbox ||= [];
  document.notificationOutbox.push({ recipients: [...new Set(recipients.map((user) => String(user?._id || user)).filter(Boolean))], ...payload });
}
