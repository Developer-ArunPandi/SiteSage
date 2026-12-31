import { USER_ROLES, type UserRole } from '@sitesage/shared';
import mongoose, { type HydratedDocument, type Model, Schema } from 'mongoose';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface IUser {
  email: string;
  passwordHash: string;
  name: string;
  role: UserRole;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type UserDocument = HydratedDocument<IUser>;
export type UserModel = Model<IUser>;

function sanitizeUserTransform(_doc: unknown, ret: Record<string, unknown>) {
  ret.id = String(ret._id);
  delete ret._id;
  delete ret.__v;
  delete ret.passwordHash;
  return ret;
}

const userSchema = new Schema<IUser>(
  {
    email: {
      type: String,
      required: [true, 'Email is required.'],
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: [254, 'Email must not exceed 254 characters.'],
      validate: {
        validator: (value: string) => EMAIL_PATTERN.test(value),
        message: 'Email must be a valid email address.',
      },
    },
    passwordHash: {
      type: String,
      required: [true, 'Password hash is required.'],
      select: false,
      minlength: [20, 'Password hash must be a hashed credential string.'],
    },
    name: {
      type: String,
      required: [true, 'Name is required.'],
      trim: true,
      minlength: [2, 'Name must be at least 2 characters.'],
      maxlength: [100, 'Name must not exceed 100 characters.'],
    },
    role: {
      type: String,
      enum: {
        values: USER_ROLES,
        message: 'Role must be one of USER or ADMIN.',
      },
      default: 'USER',
      required: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      required: true,
    },
    lastLoginAt: {
      type: Date,
      default: null,
    },
  },
  {
    collection: 'users',
    timestamps: true,
    strict: true,
    toJSON: { transform: sanitizeUserTransform },
    toObject: { transform: sanitizeUserTransform },
  },
);

userSchema.index({ role: 1, isActive: 1 });

export const User: UserModel =
  (mongoose.models.User as UserModel | undefined) ?? mongoose.model<IUser>('User', userSchema);
