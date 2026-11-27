import mongoose from 'mongoose';

const projectSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, trim: true, maxlength: 2000, default: '' },
    code: { type: String, required: true, trim: true, uppercase: true, unique: true },
    department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true },
    departments: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Department' }],
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    members: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    viewers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    creationRequestKey: { type: String, select: false },
    creationRequestHash: { type: String, select: false },
    updateRequests: [{ _id: false, key: String, hash: String }],
    notificationOutbox: { type: [{
      _id: { type: mongoose.Schema.Types.ObjectId, auto: true },
      recipients: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
      title: String,
      body: String,
      metadata: mongoose.Schema.Types.Mixed,
    }], default: [] },
    attachments: [{
      _id: false,
      key: { type: String, required: true },
      contentType: String,
      originalName: String,
      size: Number,
      checksum: String,
    }],
    status: { type: String, enum: ['active', 'archived'], default: 'active' },
  },
  { timestamps: true, optimisticConcurrency: true, toJSON: { transform(_document, result) { delete result.notificationOutbox; delete result.creationRequestKey; delete result.creationRequestHash; delete result.updateRequests; return result; } } },
);

projectSchema.index({ department: 1, status: 1 });
projectSchema.index({ owner: 1, creationRequestKey: 1 }, { unique: true, partialFilterExpression: { creationRequestKey: { $type: 'string' } } });
projectSchema.index({ 'notificationOutbox._id': 1 });

export const Project = mongoose.model('Project', projectSchema);
