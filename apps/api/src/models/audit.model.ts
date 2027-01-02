import {
  AUDIT_STATUSES,
  type AccessibilityMetricsSource,
  type AuditStatus,
  type PerformanceMetricsSource,
  type ResponsiveMetricsSource,
  type SeoMetricsSource,
} from '@sitesage/shared';
import mongoose, { type HydratedDocument, type Model, Schema, type Types } from 'mongoose';

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    if (parsed.username || parsed.password || /^https?:\/\/[^/?#]*@/i.test(value)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export interface IAuditScores {
  overall: number | null;
  performance: number | null;
  seo: number | null;
  accessibility: number | null;
  responsive: number | null;
  technical: number | null;
}

export interface IAuditSummary {
  totalFindings: number;
  critical: number;
  high: number;
  medium: number;
  low: number;
  info: number;
}

export interface IAuditScanMeta {
  finalUrl: string | null;
  httpStatus: number | null;
  loadTimeMs: number | null;
  pageTitle: string | null;
  redirectCount: number;
  viewportsTested: string[];
}

export interface IPerformanceMetrics {
  ttfbMs: number | null;
  fcpMs: number | null;
  lcpMs: number | null;
  cls: number | null;
  tbtMs: number | null;
  domContentLoadedMs: number | null;
  loadEventMs: number | null;
  transferBytes: number | null;
  decodedBytes: number | null;
  requestCount: number | null;
  renderBlockingScripts: number | null;
  renderBlockingStylesheets: number | null;
  largeResourceCount: number | null;
  largestResourceBytes: number | null;
  largestResourceUrl: string | null;
  source: PerformanceMetricsSource;
}

export interface ISeoMetrics {
  title: string | null;
  titleLength: number | null;
  metaDescription: string | null;
  metaDescriptionLength: number | null;
  canonicalUrl: string | null;
  canonicalMatchesPage: boolean | null;
  metaRobots: string | null;
  xRobotsTag: string | null;
  isIndexable: boolean | null;
  htmlLang: string | null;
  hasViewportMeta: boolean | null;
  h1Count: number | null;
  headingCount: number | null;
  skippedHeadingLevels: number | null;
  imageCount: number | null;
  imagesMissingAlt: number | null;
  internalLinkCount: number | null;
  externalLinkCount: number | null;
  linksMissingText: number | null;
  openGraphTagsCount: number | null;
  hasTwitterCard: boolean | null;
  structuredDataCount: number | null;
  structuredDataInvalidCount: number | null;
  source: SeoMetricsSource;
}

export interface IAccessibilityMetrics {
  violationCount: number | null;
  passCount: number | null;
  incompleteCount: number | null;
  inapplicableCount: number | null;
  affectedNodesCount: number | null;
  criticalCount: number | null;
  seriousCount: number | null;
  moderateCount: number | null;
  minorCount: number | null;
  wcagTagsDetected: string[];
  source: AccessibilityMetricsSource;
}

export interface IViewportInspection {
  viewport: string;
  width: number;
  height: number;
  hasHorizontalOverflow: boolean;
  scrollWidth: number;
  innerWidth: number;
  overflowPixels: number;
  overflowingElementsCount: number;
  overflowingSampleSelector: string | null;
  smallTouchTargetsCount: number;
  smallTextCount: number;
  clippedImagesCount: number;
}

export interface IResponsiveMetrics {
  hasViewportMeta: boolean | null;
  viewportMetaDisablesZoom: boolean | null;
  viewports: IViewportInspection[];
  overflowViewportCount: number | null;
  totalSmallTouchTargets: number | null;
  totalSmallTextElements: number | null;
  totalClippedImages: number | null;
  source: ResponsiveMetricsSource;
}

export interface IAudit {
  userId: Types.ObjectId;
  targetUrl: string;
  normalizedUrl: string;
  hostname: string;
  status: AuditStatus;
  scores: IAuditScores;
  summary: IAuditSummary;
  scanMeta: IAuditScanMeta;
  performanceMetrics: IPerformanceMetrics | null;
  seoMetrics: ISeoMetrics | null;
  accessibilityMetrics: IAccessibilityMetrics | null;
  responsiveMetrics: IResponsiveMetrics | null;
  errorMessage: string | null;
  startedAt: Date | null;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type AuditDocument = HydratedDocument<IAudit>;
export type AuditModel = Model<IAudit>;

const scoreField = {
  type: Number,
  min: [0, 'Score cannot be less than 0.'] as [number, string],
  max: [100, 'Score cannot exceed 100.'] as [number, string],
  default: null,
};

const nonNegativeIntField = {
  type: Number,
  min: [0, 'Count cannot be negative.'] as [number, string],
  default: 0,
  validate: {
    validator: (value: number) => Number.isInteger(value),
    message: 'Count must be an integer.',
  },
};

const auditScoresSchema = new Schema<IAuditScores>(
  {
    overall: scoreField,
    performance: scoreField,
    seo: scoreField,
    accessibility: scoreField,
    responsive: scoreField,
    technical: scoreField,
  },
  { _id: false },
);

const auditSummarySchema = new Schema<IAuditSummary>(
  {
    totalFindings: nonNegativeIntField,
    critical: nonNegativeIntField,
    high: nonNegativeIntField,
    medium: nonNegativeIntField,
    low: nonNegativeIntField,
    info: nonNegativeIntField,
  },
  { _id: false },
);

const auditScanMetaSchema = new Schema<IAuditScanMeta>(
  {
    finalUrl: {
      type: String,
      trim: true,
      maxlength: [2048, 'Final URL must not exceed 2048 characters.'],
      default: null,
    },
    httpStatus: {
      type: Number,
      min: [100, 'HTTP status must be >= 100.'],
      max: [599, 'HTTP status must be <= 599.'],
      default: null,
    },
    loadTimeMs: {
      type: Number,
      min: [0, 'Load time cannot be negative.'],
      default: null,
    },
    pageTitle: {
      type: String,
      trim: true,
      maxlength: [512, 'Page title must not exceed 512 characters.'],
      default: null,
    },
    redirectCount: {
      ...nonNegativeIntField,
      max: [20, 'Redirect count exceeds limit.'] as [number, string],
    },
    viewportsTested: {
      type: [String],
      default: [],
      validate: {
        validator: (value: string[]) => value.length <= 10,
        message: 'At most 10 viewports may be recorded.',
      },
    },
  },
  { _id: false },
);

const nullableNonNegativeNumber = {
  type: Number,
  min: [0, 'Metric value cannot be negative.'] as [number, string],
  default: null,
};

const performanceMetricsSchema = new Schema<IPerformanceMetrics>(
  {
    ttfbMs: nullableNonNegativeNumber,
    fcpMs: nullableNonNegativeNumber,
    lcpMs: nullableNonNegativeNumber,
    cls: nullableNonNegativeNumber,
    tbtMs: nullableNonNegativeNumber,
    domContentLoadedMs: nullableNonNegativeNumber,
    loadEventMs: nullableNonNegativeNumber,
    transferBytes: nullableNonNegativeNumber,
    decodedBytes: nullableNonNegativeNumber,
    requestCount: nullableNonNegativeNumber,
    renderBlockingScripts: nullableNonNegativeNumber,
    renderBlockingStylesheets: nullableNonNegativeNumber,
    largeResourceCount: nullableNonNegativeNumber,
    largestResourceBytes: nullableNonNegativeNumber,
    largestResourceUrl: { type: String, trim: true, maxlength: 2048, default: null },
    source: {
      type: String,
      enum: ['playwright', 'lighthouse'],
      required: true,
      default: 'playwright',
    },
  },
  { _id: false },
);

const seoMetricsSchema = new Schema<ISeoMetrics>(
  {
    title: { type: String, trim: true, maxlength: 512, default: null },
    titleLength: nullableNonNegativeNumber,
    metaDescription: { type: String, trim: true, maxlength: 1000, default: null },
    metaDescriptionLength: nullableNonNegativeNumber,
    canonicalUrl: { type: String, trim: true, maxlength: 2048, default: null },
    canonicalMatchesPage: { type: Boolean, default: null },
    metaRobots: { type: String, trim: true, maxlength: 500, default: null },
    xRobotsTag: { type: String, trim: true, maxlength: 500, default: null },
    isIndexable: { type: Boolean, default: null },
    htmlLang: { type: String, trim: true, maxlength: 64, default: null },
    hasViewportMeta: { type: Boolean, default: null },
    h1Count: nullableNonNegativeNumber,
    headingCount: nullableNonNegativeNumber,
    skippedHeadingLevels: nullableNonNegativeNumber,
    imageCount: nullableNonNegativeNumber,
    imagesMissingAlt: nullableNonNegativeNumber,
    internalLinkCount: nullableNonNegativeNumber,
    externalLinkCount: nullableNonNegativeNumber,
    linksMissingText: nullableNonNegativeNumber,
    openGraphTagsCount: nullableNonNegativeNumber,
    hasTwitterCard: { type: Boolean, default: null },
    structuredDataCount: nullableNonNegativeNumber,
    structuredDataInvalidCount: nullableNonNegativeNumber,
    source: {
      type: String,
      enum: ['cheerio'],
      required: true,
      default: 'cheerio',
    },
  },
  { _id: false },
);

const accessibilityMetricsSchema = new Schema<IAccessibilityMetrics>(
  {
    violationCount: nullableNonNegativeNumber,
    passCount: nullableNonNegativeNumber,
    incompleteCount: nullableNonNegativeNumber,
    inapplicableCount: nullableNonNegativeNumber,
    affectedNodesCount: nullableNonNegativeNumber,
    criticalCount: nullableNonNegativeNumber,
    seriousCount: nullableNonNegativeNumber,
    moderateCount: nullableNonNegativeNumber,
    minorCount: nullableNonNegativeNumber,
    wcagTagsDetected: {
      type: [String],
      default: [],
      validate: {
        validator: (tags: string[]) => tags.length <= 30,
        message: 'At most 30 WCAG tags may be recorded.',
      },
    },
    source: {
      type: String,
      enum: ['axe-core'],
      required: true,
      default: 'axe-core',
    },
  },
  { _id: false },
);

const viewportInspectionSchema = new Schema<IViewportInspection>(
  {
    viewport: { type: String, required: true, trim: true, maxlength: 32 },
    width: { type: Number, required: true, min: 1 },
    height: { type: Number, required: true, min: 1 },
    hasHorizontalOverflow: { type: Boolean, required: true },
    scrollWidth: { type: Number, required: true, min: 0 },
    innerWidth: { type: Number, required: true, min: 0 },
    overflowPixels: { type: Number, required: true, min: 0 },
    overflowingElementsCount: { type: Number, required: true, min: 0 },
    overflowingSampleSelector: { type: String, trim: true, maxlength: 500, default: null },
    smallTouchTargetsCount: { type: Number, required: true, min: 0 },
    smallTextCount: { type: Number, required: true, min: 0 },
    clippedImagesCount: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const responsiveMetricsSchema = new Schema<IResponsiveMetrics>(
  {
    hasViewportMeta: { type: Boolean, default: null },
    viewportMetaDisablesZoom: { type: Boolean, default: null },
    viewports: {
      type: [viewportInspectionSchema],
      default: [],
      validate: {
        validator: (items: IViewportInspection[]) => items.length <= 10,
        message: 'At most 10 responsive viewports may be recorded.',
      },
    },
    overflowViewportCount: nullableNonNegativeNumber,
    totalSmallTouchTargets: nullableNonNegativeNumber,
    totalSmallTextElements: nullableNonNegativeNumber,
    totalClippedImages: nullableNonNegativeNumber,
    source: {
      type: String,
      enum: ['playwright'],
      required: true,
      default: 'playwright',
    },
  },
  { _id: false },
);

function transformAudit(_doc: unknown, ret: Record<string, unknown>) {
  ret.id = String(ret._id);
  delete ret._id;
  delete ret.__v;
  return ret;
}

const auditSchema = new Schema<IAudit>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Audit owner userId is required.'],
      index: true,
    },
    targetUrl: {
      type: String,
      required: [true, 'Target URL is required.'],
      trim: true,
      maxlength: [2048, 'Target URL must not exceed 2048 characters.'],
      validate: {
        validator: isHttpUrl,
        message: 'Target URL must be a valid http:// or https:// URL.',
      },
    },
    normalizedUrl: {
      type: String,
      required: [true, 'Normalized URL is required.'],
      trim: true,
      maxlength: [2048, 'Normalized URL must not exceed 2048 characters.'],
      validate: {
        validator: isHttpUrl,
        message: 'Normalized URL must be a valid http:// or https:// URL.',
      },
    },
    hostname: {
      type: String,
      required: [true, 'Hostname is required.'],
      lowercase: true,
      trim: true,
      maxlength: [253, 'Hostname must not exceed 253 characters.'],
    },
    status: {
      type: String,
      enum: {
        values: AUDIT_STATUSES,
        message: 'Invalid audit status.',
      },
      default: 'queued',
      required: true,
    },
    scores: {
      type: auditScoresSchema,
      default: () => ({}),
    },
    summary: {
      type: auditSummarySchema,
      default: () => ({}),
    },
    scanMeta: {
      type: auditScanMetaSchema,
      default: () => ({}),
    },
    performanceMetrics: {
      type: performanceMetricsSchema,
      default: null,
    },
    seoMetrics: {
      type: seoMetricsSchema,
      default: null,
    },
    accessibilityMetrics: {
      type: accessibilityMetricsSchema,
      default: null,
    },
    responsiveMetrics: {
      type: responsiveMetricsSchema,
      default: null,
    },
    errorMessage: {
      type: String,
      trim: true,
      maxlength: [1000, 'Error message must not exceed 1000 characters.'],
      default: null,
    },
    startedAt: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
  },
  {
    collection: 'audits',
    timestamps: true,
    strict: true,
    toJSON: { transform: transformAudit },
    toObject: { transform: transformAudit },
  },
);

auditSchema.index({ userId: 1, createdAt: -1 });
auditSchema.index({ userId: 1, normalizedUrl: 1, createdAt: -1 });
auditSchema.index({ status: 1, createdAt: 1 });

export const Audit: AuditModel =
  (mongoose.models.Audit as AuditModel | undefined) ?? mongoose.model<IAudit>('Audit', auditSchema);
