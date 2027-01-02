import type { PerformanceMetricsDto } from '@sitesage/shared';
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
}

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
      if (isHtmlDoc) {
        try {
          await page.addScriptTag({ content: axe.source });
          accessibilityResults = (await page.evaluate(RUN_AXE_SCRIPT)) as AxeScanPayload | null;
        } catch {
          accessibilityResults = null;
        }
      }

      return {
        finalUrl: finalUrl.slice(0, 2048),
        httpStatus: response ? response.status() : null,
        loadTimeMs,
        pageTitle,
        redirectCount: Math.min(redirectCount, 20),
        viewportsTested: [`${DEFAULT_VIEWPORT.width}x${DEFAULT_VIEWPORT.height}`],
        blockedRequestCount,
        consoleErrorCount,
        performanceMetrics,
        htmlContent,
        responseHeaders,
        accessibilityResults,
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
