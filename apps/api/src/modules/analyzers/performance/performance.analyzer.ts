import type { FindingSeverity, PerformanceMetricsDto } from '@sitesage/shared';
import type { FindingSource, IFindingEvidence } from '../../../models/index.js';

export interface PerformanceFindingInput {
  category: 'performance';
  severity: FindingSeverity;
  ruleId: string;
  title: string;
  description: string;
  impact: string;
  recommendation: string;
  source: FindingSource;
  evidence: IFindingEvidence;
}

export interface PerformanceAnalysisResult {
  score: number | null;
  metrics: PerformanceMetricsDto;
  findings: PerformanceFindingInput[];
}

export interface LighthouseLikeLhr {
  categories?: {
    performance?: {
      score?: number | null;
    };
  };
  audits?: Record<string, { numericValue?: number | null } | undefined>;
}

function emptyEvidence(overrides: Partial<IFindingEvidence> = {}): IFindingEvidence {
  return {
    selector: null,
    snippet: null,
    url: null,
    value: null,
    expected: null,
    viewport: '1440x900',
    ...overrides,
  };
}

function sanitizeNonNegative(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return value;
}

function roundMs(value: number | null | undefined): number | null {
  const clean = sanitizeNonNegative(value);
  return clean === null ? null : Math.round(clean);
}

function roundCls(value: number | null | undefined): number | null {
  const clean = sanitizeNonNegative(value);
  return clean === null ? null : Math.round(clean * 1000) / 1000;
}

/**
 * Linear piecewise scoring calibrated to Core Web Vitals good/needs-improvement/poor thresholds.
 * Returns 0..100 for a single measured metric.
 */
function scoreThresholdMetric(value: number, goodMax: number, poorMin: number): number {
  if (value <= goodMax) return 100;
  if (value >= poorMin)
    return Math.max(0, Math.round(49 - Math.min(49, ((value - poorMin) / poorMin) * 49)));
  const ratio = (value - goodMax) / (poorMin - goodMax);
  return Math.round(99 - ratio * 49);
}

/**
 * Optional adapter for real Lighthouse JSON LHR reports so callers can normalize
 * Lighthouse measurements into the same deterministic PerformanceMetricsDto schema.
 */
export function extractMetricsFromLighthouseLhr(lhr: LighthouseLikeLhr): {
  lighthouseScore: number | null;
  metrics: PerformanceMetricsDto;
} {
  const audits = lhr.audits ?? {};
  const rawScore = lhr.categories?.performance?.score;
  const lighthouseScore =
    typeof rawScore === 'number' && Number.isFinite(rawScore)
      ? Math.max(0, Math.min(100, Math.round(rawScore * 100)))
      : null;

  return {
    lighthouseScore,
    metrics: {
      ttfbMs: roundMs(audits['server-response-time']?.numericValue),
      fcpMs: roundMs(audits['first-contentful-paint']?.numericValue),
      lcpMs: roundMs(audits['largest-contentful-paint']?.numericValue),
      cls: roundCls(audits['cumulative-layout-shift']?.numericValue),
      tbtMs: roundMs(audits['total-blocking-time']?.numericValue),
      domContentLoadedMs: null,
      // Lighthouse reports Time to Interactive (interactive), not Navigation Timing loadEventEnd.
      loadEventMs: null,
      transferBytes: roundMs(audits['total-byte-weight']?.numericValue),
      decodedBytes: null,
      requestCount: null,
      renderBlockingScripts: null,
      renderBlockingStylesheets: null,
      largeResourceCount: null,
      largestResourceBytes: null,
      largestResourceUrl: null,
      source: 'lighthouse',
    },
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function analyzePerformance(
  rawMetrics: PerformanceMetricsDto,
  pageUrl: string,
  overrideScore?: number | null,
): PerformanceAnalysisResult {
  const metrics: PerformanceMetricsDto = {
    ttfbMs: roundMs(rawMetrics.ttfbMs),
    fcpMs: roundMs(rawMetrics.fcpMs),
    lcpMs: roundMs(rawMetrics.lcpMs),
    cls: roundCls(rawMetrics.cls),
    tbtMs: roundMs(rawMetrics.tbtMs),
    domContentLoadedMs: roundMs(rawMetrics.domContentLoadedMs),
    loadEventMs: roundMs(rawMetrics.loadEventMs),
    transferBytes: roundMs(rawMetrics.transferBytes),
    decodedBytes: roundMs(rawMetrics.decodedBytes),
    requestCount: roundMs(rawMetrics.requestCount),
    renderBlockingScripts: roundMs(rawMetrics.renderBlockingScripts),
    renderBlockingStylesheets: roundMs(rawMetrics.renderBlockingStylesheets),
    largeResourceCount: roundMs(rawMetrics.largeResourceCount),
    largestResourceBytes: roundMs(rawMetrics.largestResourceBytes),
    largestResourceUrl: rawMetrics.largestResourceUrl
      ? rawMetrics.largestResourceUrl.slice(0, 2048)
      : null,
    source: rawMetrics.source,
  };

  // Compute weighted score using ONLY actually measured metrics (no fake defaults).
  let weightedSum = 0;
  let totalWeight = 0;

  const addMetric = (value: number | null, weight: number, goodMax: number, poorMin: number) => {
    if (value === null) return;
    weightedSum += scoreThresholdMetric(value, goodMax, poorMin) * weight;
    totalWeight += weight;
  };

  addMetric(metrics.lcpMs, 0.25, 2500, 4000);
  addMetric(metrics.cls, 0.25, 0.1, 0.25);
  addMetric(metrics.fcpMs, 0.2, 1800, 3000);
  addMetric(metrics.ttfbMs, 0.15, 800, 1800);
  addMetric(metrics.loadEventMs, 0.15, 3000, 6000);

  const computedScore =
    totalWeight > 0 ? Math.max(0, Math.min(100, Math.round(weightedSum / totalWeight))) : null;
  const score =
    typeof overrideScore === 'number' && Number.isFinite(overrideScore)
      ? Math.max(0, Math.min(100, Math.round(overrideScore)))
      : computedScore;

  const findings: PerformanceFindingInput[] = [];
  const source: FindingSource = metrics.source === 'lighthouse' ? 'lighthouse' : 'playwright';
  const safePageUrl = pageUrl.slice(0, 2048);

  if (metrics.lcpMs !== null && metrics.lcpMs > 2500) {
    const severe = metrics.lcpMs > 4000;
    findings.push({
      category: 'performance',
      severity: severe ? 'high' : 'medium',
      ruleId: 'perf-lcp-slow',
      title: severe
        ? 'Largest Contentful Paint is poor'
        : 'Largest Contentful Paint needs improvement',
      description: `LCP measured ${metrics.lcpMs} ms, exceeding the recommended Core Web Vitals threshold of 2500 ms.`,
      impact:
        'Delays the primary content becoming visible, increasing perceived load time and bounce rate.',
      recommendation:
        'Optimize and preload the hero image or primary font, reduce server response latency, and eliminate render-blocking resources above the fold.',
      source,
      evidence: emptyEvidence({
        url: safePageUrl,
        value: `${metrics.lcpMs} ms`,
        expected: '<= 2500 ms',
      }),
    });
  }

  if (metrics.cls !== null && metrics.cls > 0.1) {
    const severe = metrics.cls > 0.25;
    findings.push({
      category: 'performance',
      severity: severe ? 'high' : 'medium',
      ruleId: 'perf-cls-high',
      title: severe
        ? 'Cumulative Layout Shift is poor'
        : 'Cumulative Layout Shift needs improvement',
      description: `CLS measured ${metrics.cls}, exceeding the recommended Core Web Vitals threshold of 0.1.`,
      impact:
        'Visible elements shift unexpectedly during load, causing mis-clicks and poor reading stability.',
      recommendation:
        'Reserve explicit width/height or aspect-ratio on images, videos, and embeds; avoid inserting banners above existing content after paint.',
      source,
      evidence: emptyEvidence({
        url: safePageUrl,
        value: String(metrics.cls),
        expected: '<= 0.1',
      }),
    });
  }

  if (metrics.fcpMs !== null && metrics.fcpMs > 1800) {
    const severe = metrics.fcpMs > 3000;
    findings.push({
      category: 'performance',
      severity: severe ? 'medium' : 'low',
      ruleId: 'perf-fcp-slow',
      title: 'First Contentful Paint is slow',
      description: `FCP measured ${metrics.fcpMs} ms, above the recommended 1800 ms threshold.`,
      impact: 'Users see a blank viewport longer before initial visual feedback appears.',
      recommendation:
        'Minimize critical CSS, inline above-the-fold styles where appropriate, defer non-critical scripts, and reduce TTFB.',
      source,
      evidence: emptyEvidence({
        url: safePageUrl,
        value: `${metrics.fcpMs} ms`,
        expected: '<= 1800 ms',
      }),
    });
  }

  if (metrics.ttfbMs !== null && metrics.ttfbMs > 800) {
    const severe = metrics.ttfbMs > 1800;
    findings.push({
      category: 'performance',
      severity: severe ? 'high' : 'medium',
      ruleId: 'perf-ttfb-slow',
      title: 'Time to First Byte (TTFB) is high',
      description: `Initial server response took ${metrics.ttfbMs} ms, exceeding the recommended 800 ms target.`,
      impact:
        'Every downstream asset fetch and rendering step is delayed until the server begins responding.',
      recommendation:
        'Enable CDN/edge caching, optimize backend queries and SSR rendering, and ensure HTTP/2+ keep-alive connections.',
      source,
      evidence: emptyEvidence({
        url: safePageUrl,
        value: `${metrics.ttfbMs} ms`,
        expected: '<= 800 ms',
      }),
    });
  }

  if (metrics.transferBytes !== null && metrics.transferBytes > 2 * 1024 * 1024) {
    const severe = metrics.transferBytes > 5 * 1024 * 1024;
    findings.push({
      category: 'performance',
      severity: severe ? 'high' : 'medium',
      ruleId: 'perf-page-weight-high',
      title: 'Total network payload is excessive',
      description: `Transferred ${formatBytes(metrics.transferBytes)} during initial load, exceeding the 2.00 MB budget.`,
      impact: 'Slows page load substantially on mobile networks and increases bandwidth costs.',
      recommendation:
        'Compress images (WebP/AVIF), enable Brotli/Gzip compression, code-split JavaScript bundles, and remove unused assets.',
      source,
      evidence: emptyEvidence({
        url: safePageUrl,
        value: formatBytes(metrics.transferBytes),
        expected: '<= 2.00 MB',
      }),
    });
  }

  if (metrics.requestCount !== null && metrics.requestCount > 80) {
    const severe = metrics.requestCount > 120;
    findings.push({
      category: 'performance',
      severity: severe ? 'high' : 'medium',
      ruleId: 'perf-too-many-requests',
      title: 'High number of network requests',
      description: `Initial load triggered ${metrics.requestCount} resource requests (threshold: 80).`,
      impact: 'Increases connection overhead, contention, and main-thread scheduling latency.',
      recommendation:
        'Bundle small modules, lazy-load below-the-fold images and routes, and audit third-party scripts.',
      source,
      evidence: emptyEvidence({
        url: safePageUrl,
        value: `${metrics.requestCount} requests`,
        expected: '<= 80 requests',
      }),
    });
  }

  if (metrics.renderBlockingScripts !== null && metrics.renderBlockingScripts > 0) {
    findings.push({
      category: 'performance',
      severity: 'medium',
      ruleId: 'perf-render-blocking-scripts',
      title: 'Render-blocking scripts detected in <head>',
      description: `Found ${metrics.renderBlockingScripts} classic script tag(s) in <head> without defer, async, or type="module".`,
      impact:
        'Blocks HTML parsing and delays First Contentful Paint until scripts download and execute.',
      recommendation:
        'Add defer or async attributes to non-critical scripts, or move them to ES modules / bottom of body.',
      source,
      evidence: emptyEvidence({
        selector: 'head script:not([async]):not([defer]):not([type="module"])',
        url: safePageUrl,
        value: `${metrics.renderBlockingScripts} scripts`,
        expected: '0 render-blocking scripts',
      }),
    });
  }

  if (
    metrics.largeResourceCount !== null &&
    metrics.largeResourceCount > 0 &&
    metrics.largestResourceBytes !== null
  ) {
    findings.push({
      category: 'performance',
      severity: 'low',
      ruleId: 'perf-large-resources',
      title: 'Large individual resource(s) exceed 250 KB',
      description: `Detected ${metrics.largeResourceCount} resource(s) over 250 KB (largest: ${formatBytes(metrics.largestResourceBytes)}).`,
      impact: 'Large assets saturate bandwidth and delay hydration or visual readiness.',
      recommendation:
        'Resize and compress large images, minify/split large JS bundles, and subset custom fonts.',
      source,
      evidence: emptyEvidence({
        url: metrics.largestResourceUrl ?? safePageUrl,
        value: formatBytes(metrics.largestResourceBytes),
        expected: '<= 250.0 KB per resource',
      }),
    });
  }

  return {
    score,
    metrics,
    findings,
  };
}
