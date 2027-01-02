import type { ViewportInspectionDto } from '@sitesage/shared';
import { describe, expect, it } from 'vitest';
import { analyzeResponsive } from '../src/modules/analyzers/responsive/responsive.analyzer.js';

function makeViewport(
  viewport: string,
  width: number,
  height: number,
  overrides: Partial<ViewportInspectionDto> = {},
): ViewportInspectionDto {
  return {
    viewport,
    width,
    height,
    hasHorizontalOverflow: false,
    scrollWidth: width,
    innerWidth: width,
    overflowPixels: 0,
    overflowingElementsCount: 0,
    overflowingSampleSelector: null,
    smallTouchTargetsCount: 0,
    smallTextCount: 0,
    clippedImagesCount: 0,
    ...overrides,
  };
}

describe('Responsive analyzer (Phase 9)', () => {
  it('scores a fully responsive 3-viewport page 100 with zero findings', () => {
    const result = analyzeResponsive(
      {
        hasViewportMeta: true,
        viewportMetaDisablesZoom: false,
        viewports: [
          makeViewport('1440x900', 1440, 900),
          makeViewport('768x1024', 768, 1024),
          makeViewport('390x844', 390, 844),
        ],
        overflowViewportCount: 0,
        totalSmallTouchTargets: 0,
        totalSmallTextElements: 0,
        totalClippedImages: 0,
        source: 'playwright',
      },
      'https://resp.example.com/',
    );

    expect(result.score).toBe(100);
    expect(result.findings).toHaveLength(0);
    expect(result.metrics.overflowViewportCount).toBe(0);
    expect(result.metrics.source).toBe('playwright');
  });

  it('returns null score (never fake 100) when metrics are null or viewports list is empty', () => {
    expect(analyzeResponsive(null, 'https://empty.example.com/').score).toBeNull();
    expect(
      analyzeResponsive(
        {
          hasViewportMeta: true,
          viewportMetaDisablesZoom: false,
          viewports: [],
          overflowViewportCount: 0,
          totalSmallTouchTargets: 0,
          totalSmallTextElements: 0,
          totalClippedImages: 0,
          source: 'playwright',
        },
        'https://empty.example.com/',
      ).score,
    ).toBeNull();
  });

  it('detects missing viewport meta, disabled zoom, mobile/tablet overflow, small targets, small text, and clipped images', () => {
    const result = analyzeResponsive(
      {
        hasViewportMeta: false,
        viewportMetaDisablesZoom: true,
        viewports: [
          makeViewport('1440x900', 1440, 900),
          makeViewport('768x1024', 768, 1024, {
            hasHorizontalOverflow: true,
            scrollWidth: 850,
            overflowPixels: 82,
            overflowingElementsCount: 2,
            overflowingSampleSelector: 'table.wide',
            smallTouchTargetsCount: 2,
          }),
          makeViewport('390x844', 390, 844, {
            hasHorizontalOverflow: true,
            scrollWidth: 520,
            overflowPixels: 130,
            overflowingElementsCount: 4,
            overflowingSampleSelector: 'div.hero-banner',
            smallTouchTargetsCount: 5,
            smallTextCount: 3,
            clippedImagesCount: 1,
          }),
        ],
        overflowViewportCount: 2,
        totalSmallTouchTargets: 7,
        totalSmallTextElements: 3,
        totalClippedImages: 1,
        source: 'playwright',
      },
      'https://broken-resp.example.com/',
    );

    // 100 - 25 (no viewport) - 10 (zoom) - 10 (768 overflow) - 20 (390 overflow) - 10 (targets) - 5 (text) - 10 (img) = 10
    expect(result.score).toBe(10);
    expect(result.metrics.overflowViewportCount).toBe(2);
    expect(result.metrics.totalSmallTouchTargets).toBe(7);
    expect(result.metrics.totalSmallTextElements).toBe(3);
    expect(result.metrics.totalClippedImages).toBe(1);

    const ruleIds = result.findings.map((f) => f.ruleId);
    expect(ruleIds).toEqual(
      expect.arrayContaining([
        'resp-missing-viewport-meta',
        'resp-zoom-disabled',
        'resp-horizontal-overflow-768x1024',
        'resp-horizontal-overflow-390x844',
        'resp-small-touch-targets',
        'resp-small-text',
        'resp-clipped-images',
      ]),
    );

    const mobileOverflow = result.findings.find(
      (f) => f.ruleId === 'resp-horizontal-overflow-390x844',
    );
    expect(mobileOverflow?.severity).toBe('high');
    expect(mobileOverflow?.evidence.selector).toBe('div.hero-banner');
    expect(mobileOverflow?.evidence.viewport).toBe('390x844');
  });

  it('caps evidence URL at 2048 chars and clamps score floor at 0', () => {
    const result = analyzeResponsive(
      {
        hasViewportMeta: false,
        viewportMetaDisablesZoom: true,
        viewports: [
          makeViewport('1440x900', 1440, 900, {
            hasHorizontalOverflow: true,
            scrollWidth: 1600,
            overflowPixels: 160,
            overflowingElementsCount: 1,
          }),
          makeViewport('768x1024', 768, 1024, {
            hasHorizontalOverflow: true,
            scrollWidth: 1000,
            overflowPixels: 232,
            overflowingElementsCount: 2,
          }),
          makeViewport('390x844', 390, 844, {
            hasHorizontalOverflow: true,
            scrollWidth: 900,
            overflowPixels: 510,
            overflowingElementsCount: 3,
            smallTouchTargetsCount: 10,
            smallTextCount: 5,
            clippedImagesCount: 2,
          }),
        ],
        overflowViewportCount: 3,
        totalSmallTouchTargets: 10,
        totalSmallTextElements: 5,
        totalClippedImages: 2,
        source: 'playwright',
      },
      `https://resp.example.com/${'a'.repeat(2500)}`,
    );

    expect(result.score).toBe(0);
    expect(result.findings[0]?.evidence.url).toHaveLength(2048);
  });

  it('derives overflowPixels from scrollWidth - innerWidth when overflowPixels is omitted/zero', () => {
    const result = analyzeResponsive(
      {
        hasViewportMeta: true,
        viewportMetaDisablesZoom: false,
        viewports: [
          makeViewport('390x844', 390, 844, {
            hasHorizontalOverflow: false,
            scrollWidth: 500,
            innerWidth: 390,
            overflowPixels: 0,
            overflowingElementsCount: 1,
            overflowingSampleSelector: 'section.overflow',
          }),
        ],
        overflowViewportCount: 0,
        totalSmallTouchTargets: 0,
        totalSmallTextElements: 0,
        totalClippedImages: 0,
        source: 'playwright',
      },
      'https://derive.example.com/',
    );

    expect(result.metrics.overflowViewportCount).toBe(1);
    expect(result.metrics.viewports[0]?.overflowPixels).toBe(110);
    expect(result.metrics.viewports[0]?.hasHorizontalOverflow).toBe(true);
    expect(result.findings[0]?.ruleId).toBe('resp-horizontal-overflow-390x844');
    expect(result.findings[0]?.evidence.value).toBe('+110px overflow');
  });
});
