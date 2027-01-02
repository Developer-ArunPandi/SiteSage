import type { PerformanceMetricsDto } from '@sitesage/shared';
import { describe, expect, it } from 'vitest';
import {
  analyzePerformance,
  extractMetricsFromLighthouseLhr,
} from '../src/modules/analyzers/performance/performance.analyzer.js';

const baseMetrics: PerformanceMetricsDto = {
  ttfbMs: null,
  fcpMs: null,
  lcpMs: null,
  cls: null,
  tbtMs: null,
  domContentLoadedMs: null,
  loadEventMs: null,
  transferBytes: null,
  decodedBytes: null,
  requestCount: null,
  renderBlockingScripts: null,
  renderBlockingStylesheets: null,
  largeResourceCount: null,
  largestResourceBytes: null,
  largestResourceUrl: null,
  source: 'playwright',
};

describe('Performance analyzer (Phase 6)', () => {
  it('scores a fast page 100 with zero performance findings', () => {
    const result = analyzePerformance(
      {
        ...baseMetrics,
        lcpMs: 1200,
        cls: 0.02,
        fcpMs: 900,
        ttfbMs: 250,
        loadEventMs: 1500,
        transferBytes: 420_000,
        requestCount: 18,
        renderBlockingScripts: 0,
        largeResourceCount: 0,
      },
      'https://fast.example.com/',
    );

    expect(result.score).toBe(100);
    expect(result.findings).toHaveLength(0);
  });

  it('detects all slow/heavy performance issues with real evidence and severities', () => {
    const result = analyzePerformance(
      {
        ...baseMetrics,
        lcpMs: 5200,
        cls: 0.35,
        fcpMs: 3600,
        ttfbMs: 2100,
        loadEventMs: 7500,
        transferBytes: 6 * 1024 * 1024,
        requestCount: 130,
        renderBlockingScripts: 3,
        largeResourceCount: 2,
        largestResourceBytes: 900 * 1024,
        largestResourceUrl: 'https://slow.example.com/bundle.js',
      },
      'https://slow.example.com/',
    );

    expect(result.score).not.toBeNull();
    expect(result.score!).toBeLessThan(50);

    const ruleIds = result.findings.map((f) => f.ruleId);
    expect(ruleIds).toEqual(
      expect.arrayContaining([
        'perf-lcp-slow',
        'perf-cls-high',
        'perf-fcp-slow',
        'perf-ttfb-slow',
        'perf-page-weight-high',
        'perf-too-many-requests',
        'perf-render-blocking-scripts',
        'perf-large-resources',
      ]),
    );

    const lcpFinding = result.findings.find((f) => f.ruleId === 'perf-lcp-slow');
    expect(lcpFinding?.severity).toBe('high');
    expect(lcpFinding?.evidence.value).toBe('5200 ms');
    expect(lcpFinding?.evidence.expected).toBe('<= 2500 ms');
  });

  it('returns null score (never fake score) when zero core metrics were measured', () => {
    const result = analyzePerformance(baseMetrics, 'https://empty.example.com/');
    expect(result.score).toBeNull();
    expect(result.findings).toHaveLength(0);
  });

  it('scores partial metrics honestly using only non-null measurements', () => {
    const result = analyzePerformance(
      {
        ...baseMetrics,
        ttfbMs: 500,
        fcpMs: 1200,
      },
      'https://partial.example.com/',
    );
    expect(result.score).toBe(100);
    expect(result.metrics.lcpMs).toBeNull();
  });

  it('normalizes real Lighthouse LHR JSON via extractMetricsFromLighthouseLhr', () => {
    const extracted = extractMetricsFromLighthouseLhr({
      categories: { performance: { score: 0.82 } },
      audits: {
        'server-response-time': { numericValue: 410.4 },
        'first-contentful-paint': { numericValue: 1650.2 },
        'largest-contentful-paint': { numericValue: 2910.7 },
        'cumulative-layout-shift': { numericValue: 0.0642 },
        'total-blocking-time': { numericValue: 180.9 },
        interactive: { numericValue: 3420.1 },
        'total-byte-weight': { numericValue: 1_245_000 },
      },
    });

    expect(extracted.lighthouseScore).toBe(82);
    expect(extracted.metrics).toMatchObject({
      ttfbMs: 410,
      fcpMs: 1650,
      lcpMs: 2911,
      cls: 0.064,
      tbtMs: 181,
      loadEventMs: null,
      transferBytes: 1_245_000,
      source: 'lighthouse',
    });

    const analyzed = analyzePerformance(
      extracted.metrics,
      'https://lh.example.com/',
      extracted.lighthouseScore,
    );
    expect(analyzed.score).toBe(82);
    expect(analyzed.findings.map((f) => f.ruleId)).toEqual(['perf-lcp-slow']);
    expect(analyzed.findings[0]?.source).toBe('lighthouse');
  });

  it('sanitizes negative/non-finite metrics to null and caps evidence URL length at 2048', () => {
    const longUrl = `https://slow.example.com/${'a'.repeat(2500)}`;
    const invalidResult = analyzePerformance(
      {
        ...baseMetrics,
        lcpMs: Number.NaN,
        cls: -0.2,
        fcpMs: Number.POSITIVE_INFINITY,
        ttfbMs: -10,
        loadEventMs: Number.NaN,
      },
      longUrl,
    );
    expect(invalidResult.score).toBeNull();
    expect(invalidResult.findings).toHaveLength(0);

    const cappedResult = analyzePerformance({ ...baseMetrics, lcpMs: 4500 }, longUrl);
    expect(cappedResult.findings[0]?.evidence.url).toHaveLength(2048);
  });
});
