import mongoose from 'mongoose';

const projectSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, trim: true, maxlength: 2000, default: '' },
    code: { type: String, required: true, trim: true, uppercase: true, unique: true },
    department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    members: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    viewers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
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
  { timestamps: true },
);

projectSchema.index({ department: 1, status: 1 });

export const Project = mongoose.model('Project', projectSchema);
