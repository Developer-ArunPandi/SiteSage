import mongoose, { type HydratedDocument, type Model, Schema, type Types } from 'mongoose';

export interface IRefreshSession {
  userId: Types.ObjectId;
  tokenHash: string;
  familyId: string;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedByHash: string | null;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type RefreshSessionDocument = HydratedDocument<IRefreshSession>;
export type RefreshSessionModel = Model<IRefreshSession>;

const refreshSessionSchema = new Schema<IRefreshSession>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    tokenHash: {
      type: String,
      required: true,
      unique: true,
      length: 64,
    },
    familyId: {
      type: String,
      required: true,
      index: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    replacedByHash: {
      type: String,
      default: null,
    },
    userAgent: {
      type: String,
      maxlength: 512,
      default: null,
    },
    ipAddress: {
      type: String,
      maxlength: 64,
      default: null,
    },
  },
  {
    collection: 'refresh_sessions',
    timestamps: true,
    strict: true,
  },
);

// Automatically expire documents once expiresAt has passed.
refreshSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
refreshSessionSchema.index({ userId: 1, revokedAt: 1 });

export const RefreshSession: RefreshSessionModel =
  (mongoose.models.RefreshSession as RefreshSessionModel | undefined) ??
  mongoose.model<IRefreshSession>('RefreshSession', refreshSessionSchema);
