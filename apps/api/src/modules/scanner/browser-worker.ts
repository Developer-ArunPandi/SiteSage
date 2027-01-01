import { chromium, type Browser } from 'playwright';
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
}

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

      return {
        finalUrl: finalUrl.slice(0, 2048),
        httpStatus: response ? response.status() : null,
        loadTimeMs,
        pageTitle,
        redirectCount: Math.min(redirectCount, 20),
        viewportsTested: [`${DEFAULT_VIEWPORT.width}x${DEFAULT_VIEWPORT.height}`],
        blockedRequestCount,
        consoleErrorCount,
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
