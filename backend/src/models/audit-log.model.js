import mongoose from 'mongoose';

const auditLogSchema = new mongoose.Schema({
  entityType: { type: String, required: true, immutable: true },
  entityId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  action: { type: String, required: true, immutable: true },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  details: { type: String, trim: true, maxlength: 2000, immutable: true },
}, { timestamps: { createdAt: true, updatedAt: false } });

auditLogSchema.index({ entityType: 1, entityId: 1, createdAt: -1 });
auditLogSchema.pre(['findOneAndUpdate', 'updateOne', 'updateMany', 'deleteOne', 'deleteMany', 'findOneAndDelete'], function blockAuditMutation() {
  throw new Error('Audit logs are append-only');
});

export const AuditLog = mongoose.model('AuditLog', auditLogSchema);
