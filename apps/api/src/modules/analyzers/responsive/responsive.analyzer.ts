import type {
  FindingSeverity,
  ResponsiveMetricsDto,
  ViewportInspectionDto,
} from '@sitesage/shared';
import type { FindingSource, IFindingEvidence } from '../../../models/index.js';

export interface ResponsiveFindingInput {
  category: 'responsive';
  severity: FindingSeverity;
  ruleId: string;
  title: string;
  description: string;
  impact: string;
  recommendation: string;
  source: FindingSource;
  evidence: IFindingEvidence;
}

export interface ResponsiveAnalysisResult {
  score: number | null;
  metrics: ResponsiveMetricsDto;
  findings: ResponsiveFindingInput[];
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

function sanitizeInt(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.round(value);
}

function buildEmptyResponsiveMetrics(): ResponsiveMetricsDto {
  return {
    hasViewportMeta: null,
    viewportMetaDisablesZoom: null,
    viewports: [],
    overflowViewportCount: null,
    totalSmallTouchTargets: null,
    totalSmallTextElements: null,
    totalClippedImages: null,
    source: 'playwright',
  };
}

function sanitizeViewport(raw: ViewportInspectionDto): ViewportInspectionDto {
  const width = Math.max(1, sanitizeInt(raw.width));
  const height = Math.max(1, sanitizeInt(raw.height));
  const innerWidth = sanitizeInt(raw.innerWidth);
  const scrollWidth = sanitizeInt(raw.scrollWidth);
  const derivedOverflow = Math.max(0, scrollWidth - innerWidth);
  const overflowPixels = Math.max(derivedOverflow, sanitizeInt(raw.overflowPixels));
  const hasHorizontalOverflow = Boolean(raw.hasHorizontalOverflow || overflowPixels > 1);

  return {
    viewport: `${width}x${height}`.slice(0, 32),
    width,
    height,
    hasHorizontalOverflow,
    scrollWidth,
    innerWidth,
    overflowPixels,
    overflowingElementsCount: sanitizeInt(raw.overflowingElementsCount),
    overflowingSampleSelector: raw.overflowingSampleSelector
      ? raw.overflowingSampleSelector.replace(/\s+/g, ' ').trim().slice(0, 500) || null
      : null,
    smallTouchTargetsCount: sanitizeInt(raw.smallTouchTargetsCount),
    smallTextCount: sanitizeInt(raw.smallTextCount),
    clippedImagesCount: sanitizeInt(raw.clippedImagesCount),
  };
}

/**
 * Deterministic, evidence-based responsive inspection analyzer.
 * Evaluates real multi-viewport layout measurements captured in headless Playwright.
 */
export function analyzeResponsive(
  raw: ResponsiveMetricsDto | null | undefined,
  pageUrl: string,
): ResponsiveAnalysisResult {
  if (!raw || !Array.isArray(raw.viewports) || raw.viewports.length === 0) {
    return {
      score: null,
      metrics: buildEmptyResponsiveMetrics(),
      findings: [],
    };
  }

  const safePageUrl = pageUrl.slice(0, 2048);
  const viewports = raw.viewports.slice(0, 10).map(sanitizeViewport);
  const hasViewportMeta = typeof raw.hasViewportMeta === 'boolean' ? raw.hasViewportMeta : null;
  const viewportMetaDisablesZoom =
    typeof raw.viewportMetaDisablesZoom === 'boolean' ? raw.viewportMetaDisablesZoom : null;

  const findings: ResponsiveFindingInput[] = [];
  let deductions = 0;

  const addFinding = (penalty: number, finding: ResponsiveFindingInput) => {
    deductions += penalty;
    findings.push(finding);
  };

  if (hasViewportMeta === false) {
    addFinding(25, {
      category: 'responsive',
      severity: 'high',
      ruleId: 'resp-missing-viewport-meta',
      title: 'Missing responsive viewport meta tag',
      description: 'No <meta name="viewport"> tag with content was detected on the page.',
      impact:
        'Mobile devices fall back to a zoomed-out desktop viewport, making text and controls tiny.',
      recommendation:
        'Add <meta name="viewport" content="width=device-width, initial-scale=1"> inside <head>.',
      source: 'playwright',
      evidence: emptyEvidence({
        selector: 'meta[name="viewport"]',
        url: safePageUrl,
        value: 'Missing',
        expected: 'width=device-width, initial-scale=1',
        viewport: '390x844',
      }),
    });
  }

  if (viewportMetaDisablesZoom === true) {
    addFinding(10, {
      category: 'responsive',
      severity: 'medium',
      ruleId: 'resp-zoom-disabled',
      title: 'Viewport meta restricts pinch-to-zoom',
      description:
        'The viewport meta tag sets user-scalable=no or maximum-scale below 2, preventing users from zooming.',
      impact: 'Users with low vision cannot zoom in to read content comfortably on mobile devices.',
      recommendation:
        'Remove user-scalable=no and allow zooming up to at least maximum-scale=5 (or omit maximum-scale).',
      source: 'playwright',
      evidence: emptyEvidence({
        selector: 'meta[name="viewport"]',
        url: safePageUrl,
        value: 'Zoom restricted',
        expected: 'Pinch-to-zoom enabled',
        viewport: '390x844',
      }),
    });
  }

  let overflowViewportCount = 0;
  let totalSmallTouchTargets = 0;
  let totalSmallTextElements = 0;
  let totalClippedImages = 0;
  let worstTouchViewport: ViewportInspectionDto | null = null;
  let worstSmallTextViewport: ViewportInspectionDto | null = null;
  let worstClippedImageViewport: ViewportInspectionDto | null = null;

  for (const vp of viewports) {
    if (vp.hasHorizontalOverflow) {
      overflowViewportCount += 1;
      const isMobile = vp.width <= 480;
      addFinding(isMobile ? 20 : 10, {
        category: 'responsive',
        severity: isMobile ? 'high' : 'medium',
        ruleId: `resp-horizontal-overflow-${vp.viewport}`,
        title: `Horizontal overflow at ${vp.viewport}`,
        description: `Document scrollWidth (${vp.scrollWidth}px) exceeds viewport innerWidth (${vp.innerWidth}px) by ${vp.overflowPixels}px across ${vp.overflowingElementsCount} overflowing element(s).`,
        impact:
          'Users must pan sideways to read content or click controls, degrading mobile/tablet usability.',
        recommendation:
          'Replace fixed pixel widths with max-width: 100%, use responsive CSS grid/flex wrapping, and verify wide tables/code blocks scroll inside their own containers.',
        source: 'playwright',
        evidence: emptyEvidence({
          selector: vp.overflowingSampleSelector,
          url: safePageUrl,
          value: `+${vp.overflowPixels}px overflow`,
          expected: `scrollWidth <= ${vp.innerWidth}px`,
          viewport: vp.viewport,
        }),
      });
    }

    if (vp.width <= 768) {
      totalSmallTouchTargets += vp.smallTouchTargetsCount;
      totalSmallTextElements += vp.smallTextCount;
      if (
        vp.smallTouchTargetsCount > 0 &&
        (!worstTouchViewport ||
          vp.smallTouchTargetsCount > worstTouchViewport.smallTouchTargetsCount)
      ) {
        worstTouchViewport = vp;
      }
      if (
        vp.smallTextCount > 0 &&
        (!worstSmallTextViewport || vp.smallTextCount > worstSmallTextViewport.smallTextCount)
      ) {
        worstSmallTextViewport = vp;
      }
    }

    totalClippedImages += vp.clippedImagesCount;
    if (
      vp.clippedImagesCount > 0 &&
      (!worstClippedImageViewport ||
        vp.clippedImagesCount > worstClippedImageViewport.clippedImagesCount)
    ) {
      worstClippedImageViewport = vp;
    }
  }

  if (worstTouchViewport) {
    addFinding(10, {
      category: 'responsive',
      severity: 'medium',
      ruleId: 'resp-small-touch-targets',
      title: 'Small tap targets detected on narrow viewports',
      description: `Detected up to ${worstTouchViewport.smallTouchTargetsCount} interactive control(s) smaller than 44x44px at ${worstTouchViewport.viewport}.`,
      impact: 'Compact buttons and inputs are harder to tap accurately on touchscreens.',
      recommendation:
        'Increase padding or min-height/min-width on buttons, nav links, and form controls to at least 44x44px on touch viewports.',
      source: 'playwright',
      evidence: emptyEvidence({
        url: safePageUrl,
        value: `${worstTouchViewport.smallTouchTargetsCount} small target(s)`,
        expected: '>= 44x44px touch targets',
        viewport: worstTouchViewport.viewport,
      }),
    });
  }

  if (worstSmallTextViewport) {
    addFinding(5, {
      category: 'responsive',
      severity: 'low',
      ruleId: 'resp-small-text',
      title: 'Small font size (< 12px) detected on narrow viewports',
      description: `Found up to ${worstSmallTextViewport.smallTextCount} visible text element(s) computed below 12px at ${worstSmallTextViewport.viewport}.`,
      impact: 'Sub-12px copy strains readability on handheld screens.',
      recommendation:
        'Use a minimum body font size of 14–16px and keep secondary labels at 12px or larger.',
      source: 'playwright',
      evidence: emptyEvidence({
        url: safePageUrl,
        value: `${worstSmallTextViewport.smallTextCount} element(s) < 12px`,
        expected: '>= 12px font size',
        viewport: worstSmallTextViewport.viewport,
      }),
    });
  }

  if (worstClippedImageViewport) {
    addFinding(10, {
      category: 'responsive',
      severity: 'medium',
      ruleId: 'resp-clipped-images',
      title: 'Images overflow viewport width',
      description: `Found up to ${worstClippedImageViewport.clippedImagesCount} image(s) extending beyond the right edge of ${worstClippedImageViewport.viewport}.`,
      impact: 'Images get clipped or trigger unwanted horizontal scrolling on smaller screens.',
      recommendation:
        'Apply max-width: 100%; height: auto; to content images and use responsive srcset sizes.',
      source: 'playwright',
      evidence: emptyEvidence({
        selector: 'img',
        url: safePageUrl,
        value: `${worstClippedImageViewport.clippedImagesCount} clipped image(s)`,
        expected: '0 images overflowing viewport',
        viewport: worstClippedImageViewport.viewport,
      }),
    });
  }

  const score = Math.max(0, Math.min(100, 100 - deductions));

  return {
    score,
    metrics: {
      hasViewportMeta,
      viewportMetaDisablesZoom,
      viewports,
      overflowViewportCount,
      totalSmallTouchTargets,
      totalSmallTextElements,
      totalClippedImages,
      source: 'playwright',
    },
    findings,
  };
}
