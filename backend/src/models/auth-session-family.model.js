import mongoose from 'mongoose';

const authSessionFamilySchema = new mongoose.Schema({
  _id: { type: String, required: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  revokedAt: Date,
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
}, { timestamps: true });

export const AuthSessionFamily = mongoose.models.AuthSessionFamily || mongoose.model('AuthSessionFamily', authSessionFamilySchema);
