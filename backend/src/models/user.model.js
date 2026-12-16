import mongoose from 'mongoose';
import { normalizePhone, requireUniquePhones } from '../services/phone.service.js';

export const DEFAULT_USER_ROLES = ['admin', 'manager', 'team-lead', 'director', 'sales', 'procurement', 'manufacturing', 'production', 'digital', 'audit'];
export const USER_ROLES = DEFAULT_USER_ROLES;
export const USER_STATUSES = ['active', 'inactive', 'invited', 'suspended'];

function isTimezone(value) {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      unique: true,
    },
    designation: {
      type: String,
      trim: true,
      maxlength: 120,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    phone: {
      type: String,
      required: true,
      set: normalizePhone,
      match: [/^\+91[6-9]\d{9}$/, 'Enter a valid Indian mobile number'],
    },
    whatsappNumber: {
      type: String,
      trim: true,
    },
    role: {
      type: String,
      default: 'sales',
      lowercase: true,
      trim: true,
      match: /^[a-z][a-z0-9-]{1,39}$/,
    },
    status: {
      type: String,
      enum: USER_STATUSES,
      default: 'active',
    },
    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      default: null,
    },
    manager: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    additionalDirectors: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    reportingTo: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    teams: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Team',
      },
    ],
    territories: [
      {
        type: String,
        trim: true,
      },
    ],
    timezone: {
      type: String,
      default: 'UTC',
      validate: {
        validator: isTimezone,
        message: 'Invalid timezone',
      },
    },
    notificationPreferences: {
      inApp: {
        type: Boolean,
        default: true,
      },
      whatsapp: {
        type: Boolean,
        default: false,
      },
      morningSummary: {
        enabled: {
          type: Boolean,
          default: false,
        },
        time: {
          type: String,
          default: '08:00',
          match: /^([01]\d|2[0-3]):[0-5]\d$/,
        },
      },
    },
    lastLoginAt: Date,
    passwordChangedAt: Date,
    sessionVersion: { type: String, select: false },
  },
  {
    timestamps: true,
    autoIndex: false,
    toJSON: {
      transform(doc, ret) {
        delete ret.passwordHash;
        delete ret.sessionVersion;
        return ret;
      },
    },
  },
);

userSchema.index({ reportingTo: 1, status: 1 });
userSchema.index({ phone: 1 }, { unique: true });

userSchema.pre('save', async function verifyPhoneConstraint() {
  if (this.isNew || this.isModified('phone')) await requireUniquePhones(this.constructor.collection);
});

userSchema.pre(['updateOne', 'updateMany', 'findOneAndUpdate'], async function verifyUpdatedPhoneConstraint() {
  const update = this.getUpdate() || {};
  if (update.phone !== undefined || update.$set?.phone !== undefined || update.$setOnInsert?.phone !== undefined) {
    await requireUniquePhones(this.model.collection);
  }
});

export const User = mongoose.model('User', userSchema);
