import type {
  PerformanceMetricsDto,
  ResponsiveMetricsDto,
  ViewportInspectionDto,
} from '@sitesage/shared';
import axe from 'axe-core';
import { chromium, type Browser } from 'playwright';
import type { AxeScanPayload } from '../analyzers/accessibility/accessibility.analyzer.js';
import {
  isAllowedProtocol,
  SsrfBlockedError,
  validateAndResolveUrl,
  type DnsAddress,
  type DnsLookupFn,
} from './ssrf-guard.js';

export interface ScanWorkerConfig {
  timeoutMs: number;
  maxRedirects: number;
  disableChromiumSandbox?: boolean;
  dnsLookup?: DnsLookupFn;
}

export interface ScanResult {
  finalUrl: string;
  httpStatus: number | null;
  loadTimeMs: number;
  pageTitle: string | null;
  redirectCount: number;
  viewportsTested: string[];
  blockedRequestCount: number;
  consoleErrorCount: number;
  performanceMetrics?: PerformanceMetricsDto | null;
  htmlContent?: string | null;
  responseHeaders?: Record<string, string>;
  accessibilityResults?: AxeScanPayload | null;
  responsiveMetrics?: ResponsiveMetricsDto | null;
}

const RESPONSIVE_VIEWPORTS = [
  { name: '1440x900', width: 1440, height: 900 },
  { name: '768x1024', width: 768, height: 1024 },
  { name: '390x844', width: 390, height: 844 },
] as const;

const COLLECT_VIEWPORT_META_SCRIPT = `(() => {
  const metas = Array.from(document.querySelectorAll('meta'));
  const viewportMeta = metas.find((m) => (m.getAttribute('name') || '').toLowerCase() === 'viewport');
  const content = viewportMeta ? (viewportMeta.getAttribute('content') || '').trim() : '';
  const hasViewportMeta = Boolean(viewportMeta && content.length > 0);
  let viewportMetaDisablesZoom = false;
  if (hasViewportMeta) {
    const lower = content.toLowerCase();
    if (/user-scalable\\s*=\\s*(?:no|0|false)/.test(lower)) {
      viewportMetaDisablesZoom = true;
    } else {
      const maxScaleMatch = lower.match(/maximum-scale\\s*=\\s*([0-9.]+)/);
      if (maxScaleMatch && Number(maxScaleMatch[1]) < 2) {
        viewportMetaDisablesZoom = true;
      }
    }
  }
  return { hasViewportMeta, viewportMetaDisablesZoom };
})()`;

const COLLECT_RESPONSIVE_VIEWPORT_SCRIPT = `(() => {
  const innerWidth = Math.max(1, Math.round(window.innerWidth));
  const innerHeight = Math.max(1, Math.round(window.innerHeight));
  const docEl = document.documentElement;
  const scrollWidth = Math.round(Math.max(docEl ? docEl.scrollWidth : 0, document.body ? document.body.scrollWidth : 0));
  const overflowPixels = Math.max(0, scrollWidth - innerWidth);
  const hasHorizontalOverflow = overflowPixels > 1;

  const isVisible = (el) => {
    const style = window.getComputedStyle(el);
    if (!style || style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };

  const describeSelector = (el) => {
    const tag = (el.tagName || 'el').toLowerCase();
    if (el.id) return (tag + '#' + el.id).slice(0, 200);
    const cls = typeof el.className === 'string'
      ? el.className.trim().split(/\\s+/).filter(Boolean).slice(0, 2).join('.')
      : '';
    return (cls ? tag + '.' + cls : tag).slice(0, 200);
  };

  const hasScrollableXAncestor = (el) => {
    let parent = el.parentElement;
    let depth = 0;
    while (parent && parent !== document.body && depth < 12) {
      const pStyle = window.getComputedStyle(parent);
      if (pStyle && (pStyle.overflowX === 'auto' || pStyle.overflowX === 'scroll')) {
        return true;
      }
      parent = parent.parentElement;
      depth += 1;
    }
    return false;
  };

  const allElements = Array.from(document.querySelectorAll('body *')).slice(0, 1000);
  let overflowingElementsCount = 0;
  let overflowingSampleSelector = null;
  let clippedImagesCount = 0;

  for (const el of allElements) {
    if (!isVisible(el)) continue;
    const rect = el.getBoundingClientRect();
    if (rect.right > innerWidth + 1) {
      if (hasScrollableXAncestor(el)) continue;
      overflowingElementsCount += 1;
      if (!overflowingSampleSelector) {
        overflowingSampleSelector = describeSelector(el);
      }
      if (el.tagName === 'IMG' && el.complete && el.naturalWidth > 0) {
        clippedImagesCount += 1;
      }
    }
  }

  let smallTouchTargetsCount = 0;
  let smallTextCount = 0;

  if (innerWidth <= 768) {
    const controls = Array.from(
      document.querySelectorAll('a[href], button, input:not([type="hidden"]), select, textarea, [role="button"]'),
    ).slice(0, 500);
    for (const el of controls) {
      if (!isVisible(el)) continue;
      const style = window.getComputedStyle(el);
      if (style.display === 'inline') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 44 || rect.height < 44) {
        smallTouchTargetsCount += 1;
      }
    }

    const textEls = Array.from(
      document.querySelectorAll('p, span, a, li, button, label, td, th'),
    ).slice(0, 500);
    for (const el of textEls) {
      if (!isVisible(el)) continue;
      const hasDirectText = Array.from(el.childNodes).some(
        (node) => node.nodeType === 3 && (node.nodeValue || '').trim().length > 0,
      );
      if (!hasDirectText) continue;
      const fontSize = parseFloat(window.getComputedStyle(el).fontSize || '16');
      if (Number.isFinite(fontSize) && fontSize > 0 && fontSize < 12) {
        smallTextCount += 1;
      }
    }
  }

  return {
    viewport: innerWidth + 'x' + innerHeight,
    width: innerWidth,
    height: innerHeight,
    hasHorizontalOverflow,
    scrollWidth,
    innerWidth,
    overflowPixels,
    overflowingElementsCount,
    overflowingSampleSelector,
    smallTouchTargetsCount,
    smallTextCount,
    clippedImagesCount,
  };
})()`;

const MAX_CAPTURED_HTML_CHARS = 2 * 1024 * 1024;
const RUN_AXE_SCRIPT = `(() => {
  if (!window.axe || typeof window.axe.run !== 'function') {
    return null;
  }
  return window.axe.run(document, {
    runOnly: {
      type: 'tag',
      values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'],
    },
    resultTypes: ['violations', 'passes', 'incomplete', 'inapplicable'],
  }).then((results) => ({
    violations: Array.isArray(results.violations)
      ? results.violations.slice(0, 100).map((v) => ({
          id: String(v.id || ''),
          impact: v.impact || null,
          tags: Array.isArray(v.tags) ? v.tags.slice(0, 20) : [],
          description: String(v.description || ''),
          help: String(v.help || ''),
          helpUrl: typeof v.helpUrl === 'string' ? v.helpUrl : undefined,
          totalNodeCount: Array.isArray(v.nodes) ? v.nodes.length : 0,
          nodes: Array.isArray(v.nodes)
            ? v.nodes.slice(0, 20).map((n) => ({
                html: typeof n.html === 'string' ? n.html.slice(0, 1000) : undefined,
                target: Array.isArray(n.target) ? n.target.slice(0, 10) : [],
                failureSummary:
                  typeof n.failureSummary === 'string' ? n.failureSummary.slice(0, 800) : undefined,
              }))
            : [],
        }))
      : [],
    passCount: Array.isArray(results.passes) ? results.passes.length : 0,
    incompleteCount: Array.isArray(results.incomplete) ? results.incomplete.length : 0,
    inapplicableCount: Array.isArray(results.inapplicable) ? results.inapplicable.length : 0,
  }));
})()`;

export type ScanRunnerFn = (targetUrl: string, config: ScanWorkerConfig) => Promise<ScanResult>;

export function countRedirectHops(request: {
  redirectedFrom: () => { redirectedFrom: () => unknown } | null;
}): number {
  let hops = 0;
  let current = request.redirectedFrom();
  while (current !== null) {
    hops += 1;
    if (hops > 25) break;
    current = (
      current as { redirectedFrom: () => { redirectedFrom: () => unknown } | null }
    ).redirectedFrom();
  }
  return hops;
}

const DEFAULT_VIEWPORT = { width: 1440, height: 900 };

// Injected into the isolated Chromium page before document scripts execute.
// Kept as a plain JS script so apps/api stays strictly typed against Node (no global DOM lib).
const INIT_PERF_OBSERVER_SCRIPT = `(() => {
  const perfState = { lcpMs: null, cls: 0 };
  Object.defineProperty(window, '__ssPerf', {
    configurable: false,
    enumerable: false,
    get() {
      return { lcpMs: perfState.lcpMs, cls: perfState.cls };
    },
  });

  try {
    const lcpObserver = new PerformanceObserver((list) => {
      const entries = list.getEntries();
      const last = entries[entries.length - 1];
      if (last) {
        perfState.lcpMs = last.startTime;
      }
    });
    lcpObserver.observe({ type: 'largest-contentful-paint', buffered: true });
  } catch {
    // Observer unsupported in this context.
  }

  try {
    const clsObserver = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!entry.hadRecentInput && typeof entry.value === 'number') {
          perfState.cls += entry.value;
        }
      }
    });
    clsObserver.observe({ type: 'layout-shift', buffered: true });
  } catch {
    // Observer unsupported in this context.
  }
})();`;

const COLLECT_PERF_METRICS_SCRIPT = `(() => {
  const perfState = window.__ssPerf;
  const navEntries = performance.getEntriesByType('navigation');
  const nav = navEntries[0];
  const paintEntries = performance.getEntriesByType('paint');
  const fcpEntry = paintEntries.find((entry) => entry.name === 'first-contentful-paint');
  const resources = performance.getEntriesByType('resource');

  let transferBytes = nav ? nav.transferSize || 0 : 0;
  let decodedBytes = nav ? nav.decodedBodySize || 0 : 0;
  let largeResourceCount = 0;
  let largestResourceBytes = 0;
  let largestResourceUrl = null;
  const LARGE_THRESHOLD = 250 * 1024;

  for (const res of resources) {
    const size = res.transferSize || res.encodedBodySize || 0;
    transferBytes += size;
    decodedBytes += res.decodedBodySize || 0;
    if (size > LARGE_THRESHOLD) {
      largeResourceCount += 1;
    }
    if (size > largestResourceBytes) {
      largestResourceBytes = size;
      largestResourceUrl = res.name || null;
    }
  }

  const blockingScripts = document.querySelectorAll(
    'head script[src]:not([async]):not([defer]):not([type="module"])',
  ).length;
  const blockingStylesheets = document.querySelectorAll(
    'head link[rel="stylesheet"]:not([media="print"]):not([disabled])',
  ).length;

  return {
    ttfbMs:
      nav && nav.responseStart > 0 && nav.responseStart >= nav.requestStart
        ? Math.max(0, nav.responseStart - nav.requestStart)
        : null,
    fcpMs: fcpEntry ? Math.max(0, fcpEntry.startTime) : null,
    lcpMs:
      perfState && typeof perfState.lcpMs === 'number'
        ? Math.max(0, perfState.lcpMs)
        : null,
    cls:
      perfState && typeof perfState.cls === 'number'
        ? Math.max(0, perfState.cls)
        : null,
    tbtMs: null,
    domContentLoadedMs:
      nav && nav.domContentLoadedEventEnd > 0
        ? Math.max(0, nav.domContentLoadedEventEnd)
        : null,
    loadEventMs: nav && nav.loadEventEnd > 0 ? Math.max(0, nav.loadEventEnd) : null,
    transferBytes,
    decodedBytes,
    requestCount: resources.length + (nav ? 1 : 0),
    renderBlockingScripts: blockingScripts,
    renderBlockingStylesheets: blockingStylesheets,
    largeResourceCount,
    largestResourceBytes: largestResourceBytes > 0 ? largestResourceBytes : null,
    largestResourceUrl,
    source: 'playwright',
  };
})()`;

export async function runIsolatedBrowserScan(
  targetUrl: string,
  config: ScanWorkerConfig,
): Promise<ScanResult> {
  const dnsCache = new Map<string, DnsAddress[]>();

  // 1. Pre-flight SSRF + DNS resolution before starting browser navigation.
  const initialSafe = await validateAndResolveUrl(targetUrl, {
    dnsLookup: config.dnsLookup,
    dnsCache,
  });

  const launchArgs = [
    '--disable-dev-shm-usage',
    '--disable-gpu',
    '--disable-background-networking',
    '--disable-default-apps',
    '--disable-extensions',
    '--disable-sync',
    '--no-first-run',
  ];
  if (config.disableChromiumSandbox) {
    launchArgs.push('--no-sandbox', '--disable-setuid-sandbox');
  }

  let browser: Browser | null = null;
  let redirectCount = 0;
  let blockedRequestCount = 0;
  let consoleErrorCount = 0;
  let redirectPolicyError: SsrfBlockedError | null = null;
  const startedAt = Date.now();

  try {
    browser = await chromium.launch({
      headless: true,
      timeout: Math.min(config.timeoutMs, 20_000),
      args: launchArgs,
    });

    const context = await browser.newContext({
      viewport: DEFAULT_VIEWPORT,
      javaScriptEnabled: true,
      ignoreHTTPSErrors: false,
      acceptDownloads: false,
      serviceWorkers: 'block',
      userAgent: 'SiteSageBot/0.1 (+https://sitesage.dev)',
    });

    try {
      const page = await context.newPage();
      page.setDefaultTimeout(config.timeoutMs);
      page.setDefaultNavigationTimeout(config.timeoutMs);

      // Observe Core Web Vitals (LCP, CLS) natively before document scripts execute.
      await page.addInitScript(INIT_PERF_OBSERVER_SCRIPT);

      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          consoleErrorCount += 1;
        }
      });

      // Revalidate EVERY request (main document, iframes, XHR, fetch, images, scripts)
      // and enforce the redirect hop ceiling synchronously before the hop executes.
      await context.route('**/*', async (route) => {
        const req = route.request();
        const reqUrl = req.url();
        if (reqUrl === 'about:blank') {
          await route.continue();
          return;
        }

        const isMainNavigation = req.isNavigationRequest() && req.frame() === page.mainFrame();
        if (isMainNavigation) {
          const hopCount = countRedirectHops(req);
          redirectCount = Math.max(redirectCount, hopCount);
          if (hopCount > config.maxRedirects) {
            blockedRequestCount += 1;
            redirectPolicyError = new SsrfBlockedError(
              `Redirect limit exceeded (max ${config.maxRedirects}).`,
            );
            await route.abort('blockedbyclient');
            return;
          }
        }

        if (!isAllowedProtocol(reqUrl)) {
          blockedRequestCount += 1;
          if (isMainNavigation) {
            redirectPolicyError = new SsrfBlockedError(
              'Redirect destination protocol is not permitted.',
            );
          }
          await route.abort('blockedbyclient');
          return;
        }

        try {
          await validateAndResolveUrl(reqUrl, {
            dnsLookup: config.dnsLookup,
            dnsCache,
          });
          await route.continue();
        } catch (err) {
          blockedRequestCount += 1;
          if (isMainNavigation) {
            redirectPolicyError =
              err instanceof SsrfBlockedError
                ? err
                : new SsrfBlockedError('Navigation blocked by SSRF policy.');
          }
          await route.abort('blockedbyclient');
        }
      });

      const response = await page.goto(initialSafe.url, {
        waitUntil: 'domcontentloaded',
        timeout: config.timeoutMs,
      });

      if (redirectPolicyError) {
        throw redirectPolicyError;
      }

      const finalUrl = page.url();
      // Final verification on settled URL after client-side redirects.
      await validateAndResolveUrl(finalUrl, {
        dnsLookup: config.dnsLookup,
        dnsCache,
      });

      const loadTimeMs = Math.max(0, Date.now() - startedAt);
      const rawTitle = await page.title().catch(() => '');
      const pageTitle = rawTitle.trim().length > 0 ? rawTitle.trim().slice(0, 512) : null;

      // Allow paint/LCP observers a brief window to flush entries cleanly.
      await page
        .waitForLoadState('load', { timeout: Math.min(config.timeoutMs, 5_000) })
        .catch(() => undefined);
      await page.waitForTimeout(250);

      const performanceMetrics = (await page
        .evaluate(COLLECT_PERF_METRICS_SCRIPT)
        .catch(() => null)) as PerformanceMetricsDto | null;

      const rawHtml = await page.content().catch(() => null);
      const htmlContent =
        typeof rawHtml === 'string' && rawHtml.length > 0
          ? rawHtml.slice(0, MAX_CAPTURED_HTML_CHARS)
          : null;
      const rawHeaders = response ? await response.allHeaders().catch(() => ({})) : {};
      const responseHeaders: Record<string, string> = {};
      for (const [key, value] of Object.entries(rawHeaders)) {
        if (typeof value === 'string') {
          responseHeaders[key.toLowerCase()] = value;
        }
      }

      const contentType = responseHeaders['content-type'];
      const isHtmlDoc = !contentType || /text\/html|application\/xhtml\+xml/i.test(contentType);
      let accessibilityResults: AxeScanPayload | null = null;
      let responsiveMetrics: ResponsiveMetricsDto | null = null;
      const viewportsTested: string[] = [];

      if (isHtmlDoc) {
        try {
          await page.addScriptTag({ content: axe.source });
          accessibilityResults = (await page.evaluate(RUN_AXE_SCRIPT)) as AxeScanPayload | null;
        } catch {
          accessibilityResults = null;
        }

        try {
          const metaInfo = (await page.evaluate(COLLECT_VIEWPORT_META_SCRIPT)) as {
            hasViewportMeta: boolean;
            viewportMetaDisablesZoom: boolean;
          };
          const vpResults: ViewportInspectionDto[] = [];
          for (const vp of RESPONSIVE_VIEWPORTS) {
            await page.setViewportSize({ width: vp.width, height: vp.height });
            await page.waitForTimeout(150);
            const result = (await page.evaluate(
              COLLECT_RESPONSIVE_VIEWPORT_SCRIPT,
            )) as ViewportInspectionDto;
            vpResults.push({ ...result, viewport: vp.name, width: vp.width, height: vp.height });
            viewportsTested.push(vp.name);
          }

          if (vpResults.length > 0) {
            responsiveMetrics = {
              hasViewportMeta: metaInfo.hasViewportMeta,
              viewportMetaDisablesZoom: metaInfo.viewportMetaDisablesZoom,
              viewports: vpResults,
              overflowViewportCount: vpResults.filter((v) => v.hasHorizontalOverflow).length,
              totalSmallTouchTargets: vpResults.reduce(
                (acc, v) => acc + v.smallTouchTargetsCount,
                0,
              ),
              totalSmallTextElements: vpResults.reduce((acc, v) => acc + v.smallTextCount, 0),
              totalClippedImages: vpResults.reduce((acc, v) => acc + v.clippedImagesCount, 0),
              source: 'playwright',
            };
          }
        } catch {
          responsiveMetrics = null;
        }
      }

      return {
        finalUrl: finalUrl.slice(0, 2048),
        httpStatus: response ? response.status() : null,
        loadTimeMs,
        pageTitle,
        redirectCount: Math.min(redirectCount, 20),
        viewportsTested:
          viewportsTested.length > 0
            ? viewportsTested
            : [`${DEFAULT_VIEWPORT.width}x${DEFAULT_VIEWPORT.height}`],
        blockedRequestCount,
        consoleErrorCount,
        performanceMetrics,
        htmlContent,
        responseHeaders,
        accessibilityResults,
        responsiveMetrics,
      };
    } finally {
      await context.close().catch(() => undefined);
    }
  } finally {
    if (browser) {
      await browser.close().catch(() => undefined);
    }
  }
}
