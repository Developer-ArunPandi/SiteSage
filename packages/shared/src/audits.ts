import { z } from 'zod';
import {
  AUDIT_CATEGORIES,
  AUDIT_STATUSES,
  FINDING_SEVERITIES,
  type AuditCategory,
  type AuditStatus,
  type FindingSeverity,
} from './constants.js';

export const MAX_URL_LENGTH = 2048;

export interface AuditScoresDto {
  overall: number | null;
  performance: number | null;
  seo: number | null;
  accessibility: number | null;
  responsive: number | null;
  technical: number | null;
}

export interface AuditSummaryDto {
  totalFindings: number;
  critical: number;
  high: number;
  medium: number;
  low: number;
  info: number;
}

export interface AuditScanMetaDto {
  finalUrl: string | null;
  httpStatus: number | null;
  loadTimeMs: number | null;
  pageTitle: string | null;
  redirectCount: number;
  viewportsTested: string[];
}

export type PerformanceMetricsSource = 'playwright' | 'lighthouse';
export type SeoMetricsSource = 'cheerio';
export type AccessibilityMetricsSource = 'axe-core';
export type ResponsiveMetricsSource = 'playwright';

export interface ViewportInspectionDto {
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

export interface ResponsiveMetricsDto {
  hasViewportMeta: boolean | null;
  viewportMetaDisablesZoom: boolean | null;
  viewports: ViewportInspectionDto[];
  overflowViewportCount: number | null;
  totalSmallTouchTargets: number | null;
  totalSmallTextElements: number | null;
  totalClippedImages: number | null;
  source: ResponsiveMetricsSource;
}

export interface AccessibilityMetricsDto {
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

export interface SeoMetricsDto {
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

export interface PerformanceMetricsDto {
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

export interface FindingEvidenceDto {
  selector: string | null;
  snippet: string | null;
  url: string | null;
  value: string | null;
  expected: string | null;
  viewport: string | null;
}

export interface FindingExplanationDto {
  summary: string;
  whyItMatters: string;
  howToFix: string;
  steps: string[];
  generatedBy: 'template' | 'local-ai';
}

export interface AuditFindingDto {
  id: string;
  auditId: string;
  userId: string;
  category: AuditCategory;
  severity: FindingSeverity;
  ruleId: string;
  title: string;
  description: string;
  impact: string;
  recommendation: string;
  source: string;
  evidence: FindingEvidenceDto;
  explanation: FindingExplanationDto | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuditDto {
  id: string;
  userId: string;
  targetUrl: string;
  normalizedUrl: string;
  hostname: string;
  status: AuditStatus;
  scores: AuditScoresDto;
  summary: AuditSummaryDto;
  scanMeta: AuditScanMetaDto;
  performanceMetrics: PerformanceMetricsDto | null;
  seoMetrics: SeoMetricsDto | null;
  accessibilityMetrics: AccessibilityMetricsDto | null;
  responsiveMetrics: ResponsiveMetricsDto | null;
  errorMessage: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuditDashboardStatsDto {
  totalAudits: number;
  queued: number;
  running: number;
  completed: number;
  failed: number;
  averageOverallScore: number | null;
}

export interface NormalizedTargetUrl {
  targetUrl: string;
  normalizedUrl: string;
  hostname: string;
}

export interface UrlCheckResult {
  valid: boolean;
  message: string;
  normalized?: NormalizedTargetUrl;
}

function isBlockedIpv4(a: number, b: number): boolean {
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function isObviousBlockedHostname(rawHostname: string): boolean {
  const host = rawHostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.+$/, '');

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host === '0.0.0.0'
  ) {
    return true;
  }

  // IPv6 literal checks (only run when ':' is present so public domains like
  // fdic.gov or fcp.example.com are never falsely rejected).
  if (host.includes(':')) {
    if (
      host === '::' ||
      host === '::1' ||
      host.startsWith('fe80:') ||
      host.startsWith('fc') ||
      host.startsWith('fd')
    ) {
      return true;
    }

    // IPv4-mapped IPv6 in dotted form (::ffff:127.0.0.1) or hex form (::ffff:7f00:1).
    const mappedPrefix = '::ffff:';
    if (host.startsWith(mappedPrefix)) {
      const rest = host.slice(mappedPrefix.length);
      const dotted = rest.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
      if (dotted) {
        return isBlockedIpv4(Number(dotted[1]), Number(dotted[2]));
      }
      const hexPair = rest.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
      if (hexPair && hexPair[1]) {
        const hi = parseInt(hexPair[1], 16);
        const a = (hi >> 8) & 0xff;
        const b = hi & 0xff;
        return isBlockedIpv4(a, b);
      }
      // Block any unexpected ::ffff: representation conservatively.
      return true;
    }

    return false;
  }

  // IPv4 literal checks (early pre-flight filter; full DNS + IP range + redirect
  // SSRF verification runs inside the isolated Phase 5 scanner worker).
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    return isBlockedIpv4(Number(ipv4Match[1]), Number(ipv4Match[2]));
  }

  return false;
}

export function validateAndNormalizeTargetUrl(raw: string): UrlCheckResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, message: 'Enter a website URL to validate.' };
  }

  if (trimmed.length > MAX_URL_LENGTH) {
    return {
      valid: false,
      message: `URL must not exceed ${MAX_URL_LENGTH} characters.`,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      message: 'Enter a valid URL including protocol, e.g. https://example.com',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      valid: false,
      message: 'Only http:// and https:// protocols are permitted.',
    };
  }

  if (parsed.username || parsed.password || /^https?:\/\/[^/?#]*@/i.test(trimmed)) {
    return {
      valid: false,
      message: 'URLs containing embedded credentials are not allowed.',
    };
  }

  if (isObviousBlockedHostname(parsed.hostname)) {
    return {
      valid: false,
      message: 'Localhost, private network, and link-local destinations are not allowed.',
    };
  }

  // Build normalized canonical URL (remove fragment, lowercase scheme/host, strip default port).
  parsed.hash = '';
  const hostname = parsed.hostname.toLowerCase();
  const normalizedUrl = parsed.toString();

  return {
    valid: true,
    message: 'Valid URL syntax. Full SSRF & DNS verification runs server-side starting Phase 5.',
    normalized: {
      targetUrl: trimmed,
      normalizedUrl,
      hostname,
    },
  };
}

export const createAuditSchema = z.object({
  url: z
    .string()
    .trim()
    .min(1, 'Enter a website URL to analyze.')
    .max(MAX_URL_LENGTH, `URL must not exceed ${MAX_URL_LENGTH} characters.`)
    .superRefine((value, ctx) => {
      const check = validateAndNormalizeTargetUrl(value);
      if (!check.valid) {
        ctx.addIssue({
          code: 'custom',
          message: check.message,
        });
      }
    }),
});

export type CreateAuditInput = z.infer<typeof createAuditSchema>;

export const listAuditsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  status: z.enum(AUDIT_STATUSES).optional(),
  search: z.string().trim().max(120).optional(),
});

export type ListAuditsQuery = z.infer<typeof listAuditsQuerySchema>;

export const listFindingsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  category: z.enum(AUDIT_CATEGORIES).optional(),
  severity: z.enum(FINDING_SEVERITIES).optional(),
});

export type ListFindingsQuery = z.infer<typeof listFindingsQuerySchema>;
