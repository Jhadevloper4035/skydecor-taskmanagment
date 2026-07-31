import mongoose from 'mongoose';
import { DEFAULT_USER_ROLES } from './user.model.js';

const roleSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      unique: true,
      match: /^[a-z][a-z0-9-]{1,39}$/,
    },
    label: {
      type: String,
      required: true,
      trim: true,
    },
    system: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true },
);

export const Role = mongoose.models.Role || mongoose.model('Role', roleSchema);

export async function ensureDefaultRoles() {
  for (const name of DEFAULT_USER_ROLES) {
    if (!(await Role.exists({ name }))) {
      await Role.create({ name, label: name.replaceAll('-', ' '), system: true });
    }
  }
}
