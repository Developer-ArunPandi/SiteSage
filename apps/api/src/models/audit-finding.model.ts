import {
  AUDIT_CATEGORIES,
  FINDING_SEVERITIES,
  type AuditCategory,
  type FindingSeverity,
} from '@sitesage/shared';
import mongoose, { type HydratedDocument, type Model, Schema, type Types } from 'mongoose';

export const FINDING_SOURCES = [
  'lighthouse',
  'axe-core',
  'playwright',
  'cheerio',
  'technical',
  'system',
] as const;
export type FindingSource = (typeof FINDING_SOURCES)[number];

export const EXPLANATION_GENERATORS = ['template', 'local-ai'] as const;
export type ExplanationGenerator = (typeof EXPLANATION_GENERATORS)[number];

export interface IFindingEvidence {
  selector: string | null;
  snippet: string | null;
  url: string | null;
  value: string | null;
  expected: string | null;
  viewport: string | null;
}

export interface IFindingExplanation {
  summary: string;
  whyItMatters: string;
  howToFix: string;
  steps: string[];
  generatedBy: ExplanationGenerator;
}

export interface IAuditFinding {
  auditId: Types.ObjectId;
  userId: Types.ObjectId;
  category: AuditCategory;
  severity: FindingSeverity;
  ruleId: string;
  title: string;
  description: string;
  impact: string;
  recommendation: string;
  source: FindingSource;
  evidence: IFindingEvidence;
  explanation: IFindingExplanation | null;
  createdAt: Date;
  updatedAt: Date;
}

export type AuditFindingDocument = HydratedDocument<IAuditFinding>;
export type AuditFindingModel = Model<IAuditFinding>;

const evidenceSchema = new Schema<IFindingEvidence>(
  {
    selector: { type: String, trim: true, maxlength: 500, default: null },
    snippet: { type: String, maxlength: 4000, default: null },
    url: { type: String, trim: true, maxlength: 2048, default: null },
    value: { type: String, maxlength: 500, default: null },
    expected: { type: String, maxlength: 500, default: null },
    viewport: { type: String, trim: true, maxlength: 64, default: null },
  },
  { _id: false },
);

const explanationSchema = new Schema<IFindingExplanation>(
  {
    summary: { type: String, required: true, maxlength: 1000 },
    whyItMatters: { type: String, required: true, maxlength: 1500 },
    howToFix: { type: String, required: true, maxlength: 2000 },
    steps: {
      type: [String],
      default: [],
      validate: {
        validator: (steps: string[]) => steps.length <= 20,
        message: 'Explanation steps cannot exceed 20 items.',
      },
    },
    generatedBy: {
      type: String,
      enum: {
        values: EXPLANATION_GENERATORS,
        message: 'Invalid explanation generator.',
      },
      required: true,
    },
  },
  { _id: false },
);

function transformFinding(_doc: unknown, ret: Record<string, unknown>) {
  ret.id = String(ret._id);
  delete ret._id;
  delete ret.__v;
  return ret;
}

const auditFindingSchema = new Schema<IAuditFinding>(
  {
    auditId: {
      type: Schema.Types.ObjectId,
      ref: 'Audit',
      required: [true, 'auditId is required.'],
      index: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Finding owner userId is required.'],
      index: true,
    },
    category: {
      type: String,
      enum: {
        values: AUDIT_CATEGORIES,
        message: 'Invalid finding category.',
      },
      required: [true, 'Finding category is required.'],
    },
    severity: {
      type: String,
      enum: {
        values: FINDING_SEVERITIES,
        message: 'Invalid finding severity.',
      },
      required: [true, 'Finding severity is required.'],
    },
    ruleId: {
      type: String,
      required: [true, 'ruleId is required.'],
      trim: true,
      maxlength: [120, 'ruleId must not exceed 120 characters.'],
    },
    title: {
      type: String,
      required: [true, 'Finding title is required.'],
      trim: true,
      maxlength: [200, 'Finding title must not exceed 200 characters.'],
    },
    description: {
      type: String,
      required: [true, 'Finding description is required.'],
      maxlength: [2000, 'Finding description must not exceed 2000 characters.'],
    },
    impact: {
      type: String,
      default: '',
      maxlength: [1000, 'Finding impact must not exceed 1000 characters.'],
    },
    recommendation: {
      type: String,
      default: '',
      maxlength: [2000, 'Finding recommendation must not exceed 2000 characters.'],
    },
    source: {
      type: String,
      enum: {
        values: FINDING_SOURCES,
        message: 'Invalid finding source.',
      },
      required: [true, 'Finding source is required.'],
    },
    evidence: {
      type: evidenceSchema,
      default: () => ({}),
    },
    explanation: {
      type: explanationSchema,
      default: null,
    },
  },
  {
    collection: 'audit_findings',
    timestamps: true,
    strict: true,
    toJSON: { transform: transformFinding },
    toObject: { transform: transformFinding },
  },
);

auditFindingSchema.index({ auditId: 1, severity: 1, category: 1 });
auditFindingSchema.index({ userId: 1, auditId: 1 });
auditFindingSchema.index({ auditId: 1, ruleId: 1 });

export const AuditFinding: AuditFindingModel =
  (mongoose.models.AuditFinding as AuditFindingModel | undefined) ??
  mongoose.model<IAuditFinding>('AuditFinding', auditFindingSchema);
