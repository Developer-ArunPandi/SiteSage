import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { loadEnv } from '../src/config/env.js';
import { Audit, AuditFinding, User } from '../src/models/index.js';
import { signAccessToken } from '../src/modules/auth/auth.service.js';
import { ScanQueueLimiter } from '../src/modules/scanner/scan-orchestrator.js';
import { SsrfBlockedError } from '../src/modules/scanner/ssrf-guard.js';

const MONGOD_CANDIDATES = [
  'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe',
  'C:\\Program Files\\MongoDB\\Server\\7.0\\bin\\mongod.exe',
];
const mongodPath = MONGOD_CANDIDATES.find((candidate) => existsSync(candidate));

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close();
        reject(new Error('Failed to allocate ephemeral port'));
        return;
      }
      const { port } = address;
      server.close(() => resolve(port));
    });
    server.on('error', reject);
  });
}

async function waitForMongod(proc: ChildProcess, timeoutMs = 15_000): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('Timed out waiting for ephemeral mongod startup'));
      }
    }, timeoutMs);
    const onData = (chunk: Buffer) => {
      if (!settled && chunk.toString().includes('Waiting for connections')) {
        settled = true;
        clearTimeout(timer);
        resolve();
      }
    };
    proc.stdout?.on('data', onData);
    proc.stderr?.on('data', onData);
    proc.once('exit', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`mongod exited prematurely with code ${code ?? 'unknown'}`));
      }
    });
  });
}

async function waitForStatus(auditId: string, target: string, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const doc = await Audit.findById(auditId);
    if (doc && doc.status === target) return doc;
    await new Promise((r) => setTimeout(r, 30));
  }
  throw new Error(`Timed out waiting for audit ${auditId} to reach status "${target}"`);
}

describe('ScanQueueLimiter', () => {
  it('enforces maxConcurrent ceiling', async () => {
    const limiter = new ScanQueueLimiter(2);
    let current = 0;
    let maxSeen = 0;

    const runTask = () =>
      limiter.run(async () => {
        current += 1;
        maxSeen = Math.max(maxSeen, current);
        await new Promise((r) => setTimeout(r, 25));
        current -= 1;
      });

    await Promise.all([runTask(), runTask(), runTask(), runTask(), runTask()]);
    expect(maxSeen).toBeLessThanOrEqual(2);
  });
});

describe.skipIf(!mongodPath)('Secure browser scanning API (live MongoDB)', () => {
  let mongodProc: ChildProcess | null = null;
  let dbPath: string | null = null;
  const env = loadEnv({
    NODE_ENV: 'test',
    API_PREFIX: '/api/v1',
    JWT_ACCESS_SECRET: 'test-access-secret-value-at-least-32-chars-long',
    JWT_REFRESH_SECRET: 'test-refresh-secret-value-at-least-32-chars-long',
    RATE_LIMIT_MAX_REQUESTS: '500',
    AUDIT_SUBMIT_RATE_LIMIT_MAX_REQUESTS: '50',
  });

  let userAToken = '';
  let userAId = '';
  let userBToken = '';
  let adminToken = '';

  beforeAll(async () => {
    if (!mongodPath) return;
    const port = await getFreePort();
    dbPath = mkdtempSync(join(tmpdir(), 'sitesage-scan-test-'));
    mongodProc = spawn(
      mongodPath,
      ['--dbpath', dbPath, '--port', String(port), '--bind_ip', '127.0.0.1', '--noauth'],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    await waitForMongod(mongodProc);
    await connectDatabase(`mongodb://127.0.0.1:${port}/sitesage_scan_test`);
    await Promise.all([User.syncIndexes(), Audit.syncIndexes(), AuditFinding.syncIndexes()]);
  }, 30_000);

  beforeEach(async () => {
    await Promise.all([User.deleteMany({}), Audit.deleteMany({}), AuditFinding.deleteMany({})]);
    const hash = await bcrypt.hash('Password123', 10);
    const [userA, userB, admin] = await Promise.all([
      User.create({ email: 'a@example.com', name: 'User A', passwordHash: hash }),
      User.create({ email: 'b@example.com', name: 'User B', passwordHash: hash }),
      User.create({ email: 'admin@example.com', name: 'Admin', passwordHash: hash, role: 'ADMIN' }),
    ]);
    userAId = userA._id.toString();
    userAToken = signAccessToken(env, { id: userAId, role: 'USER' });
    userBToken = signAccessToken(env, { id: userB._id.toString(), role: 'USER' });
    adminToken = signAccessToken(env, { id: admin._id.toString(), role: 'ADMIN' });
  });

  afterAll(async () => {
    await disconnectDatabase();
    if (mongodProc && !mongodProc.killed) {
      mongodProc.kill('SIGTERM');
      await new Promise((resolve) => mongodProc?.once('exit', resolve));
    }
    if (dbPath) {
      rmSync(dbPath, { recursive: true, force: true });
    }
  }, 15_000);

  it('triggers scan (202), enforces ownership (403), prevents double-scan (409), and saves real scanMeta', async () => {
    const runner = vi.fn().mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 80));
      return {
        finalUrl: 'https://www.example.com/',
        httpStatus: 200,
        loadTimeMs: 412,
        pageTitle: 'Example Domain',
        redirectCount: 1,
        viewportsTested: ['1440x900'],
        blockedRequestCount: 0,
        consoleErrorCount: 0,
      };
    });

    const app = createApp(env, { scannerOptions: { runner } });
    const createRes = await request(app)
      .post('/api/v1/audits')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ url: 'https://example.com' });
    const auditId = createRes.body.data.audit.id as string;

    // Unauthenticated & non-owner blocked
    expect((await request(app).post(`/api/v1/audits/${auditId}/scan`)).status).toBe(401);
    expect(
      (
        await request(app)
          .post(`/api/v1/audits/${auditId}/scan`)
          .set('Authorization', `Bearer ${userBToken}`)
      ).status,
    ).toBe(403);

    // Owner starts scan -> 202 running
    const startRes = await request(app)
      .post(`/api/v1/audits/${auditId}/scan`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(startRes.status).toBe(202);
    expect(startRes.body.data.audit.status).toBe('running');

    // Duplicate concurrent scan rejected -> 409
    const dupRes = await request(app)
      .post(`/api/v1/audits/${auditId}/scan`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(dupRes.status).toBe(409);

    const finished = await waitForStatus(auditId, 'completed');
    expect(finished.scanMeta).toMatchObject({
      finalUrl: 'https://www.example.com/',
      httpStatus: 200,
      loadTimeMs: 412,
      pageTitle: 'Example Domain',
      redirectCount: 1,
      viewportsTested: ['1440x900'],
    });
    // Real analyzer scores stay null until Phases 6-10
    expect(finished.scores.overall).toBeNull();
  });

  it('persists sanitized error message when worker blocks an SSRF destination', async () => {
    const runner = vi
      .fn()
      .mockRejectedValue(
        new SsrfBlockedError('Hostname resolves to a blocked private or internal IP address.'),
      );
    const app = createApp(env, { scannerOptions: { runner } });

    const createRes = await request(app)
      .post('/api/v1/audits')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ url: 'https://rebind.example.com' });
    const auditId = createRes.body.data.audit.id as string;

    const startRes = await request(app)
      .post(`/api/v1/audits/${auditId}/scan`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(startRes.status).toBe(202);

    const failed = await waitForStatus(auditId, 'failed');
    expect(failed.errorMessage).toBe(
      'Hostname resolves to a blocked private or internal IP address.',
    );
  });

  it('persists real performance scores, metrics, findings, and summary counts via GET /:id/findings', async () => {
    const runner = vi.fn().mockResolvedValue({
      finalUrl: 'https://perf.example.com/',
      httpStatus: 200,
      loadTimeMs: 1850,
      pageTitle: 'Perf Test',
      redirectCount: 0,
      viewportsTested: ['1440x900'],
      blockedRequestCount: 0,
      consoleErrorCount: 0,
      performanceMetrics: {
        ttfbMs: 1200,
        fcpMs: 2200,
        lcpMs: 4300,
        cls: 0.05,
        tbtMs: null,
        domContentLoadedMs: 1500,
        loadEventMs: 3200,
        transferBytes: 2_500_000,
        decodedBytes: 3_100_000,
        requestCount: 45,
        renderBlockingScripts: 2,
        renderBlockingStylesheets: 1,
        largeResourceCount: 1,
        largestResourceBytes: 600_000,
        largestResourceUrl: 'https://perf.example.com/hero.jpg',
        source: 'playwright' as const,
      },
    });
    const app = createApp(env, { scannerOptions: { runner } });

    const createRes = await request(app)
      .post('/api/v1/audits')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ url: 'https://perf.example.com' });
    const auditId = createRes.body.data.audit.id as string;

    const startRes = await request(app)
      .post(`/api/v1/audits/${auditId}/scan`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(startRes.status).toBe(202);

    const completed = await waitForStatus(auditId, 'completed');
    expect(completed.scores.performance).toBeTypeOf('number');
    expect(completed.scores.overall).toBe(completed.scores.performance);
    expect(completed.performanceMetrics?.lcpMs).toBe(4300);
    expect(completed.summary.totalFindings).toBe(6);
    expect(completed.summary.high).toBe(1);
    expect(completed.summary.medium).toBe(3);
    expect(completed.summary.low).toBe(2);

    // Non-owner blocked from findings
    expect(
      (
        await request(app)
          .get(`/api/v1/audits/${auditId}/findings`)
          .set('Authorization', `Bearer ${userBToken}`)
      ).status,
    ).toBe(403);

    // Owner retrieves persisted performance findings
    const findingsRes = await request(app)
      .get(`/api/v1/audits/${auditId}/findings?category=performance`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(findingsRes.status).toBe(200);
    expect(findingsRes.body.data.pagination.total).toBe(6);
    expect(findingsRes.body.data.items.map((f: { ruleId: string }) => f.ruleId)).toEqual(
      expect.arrayContaining([
        'perf-lcp-slow',
        'perf-fcp-slow',
        'perf-ttfb-slow',
        'perf-page-weight-high',
        'perf-render-blocking-scripts',
        'perf-large-resources',
      ]),
    );

    // Unauthenticated, invalid ID, invalid query params, not found
    expect((await request(app).get(`/api/v1/audits/${auditId}/findings`)).status).toBe(401);
    expect(
      (
        await request(app)
          .get('/api/v1/audits/not-an-id/findings')
          .set('Authorization', `Bearer ${userAToken}`)
      ).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .get(`/api/v1/audits/${auditId}/findings?category=invalid`)
          .set('Authorization', `Bearer ${userAToken}`)
      ).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .get(`/api/v1/audits/${auditId}/findings?severity=extreme`)
          .set('Authorization', `Bearer ${userAToken}`)
      ).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .get(`/api/v1/audits/${auditId}/findings?limit=999`)
          .set('Authorization', `Bearer ${userAToken}`)
      ).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .get('/api/v1/audits/507f1f77bcf86cd799439099/findings')
          .set('Authorization', `Bearer ${userAToken}`)
      ).status,
    ).toBe(404);

    // Admin can access owner's findings and filter by severity
    const adminHighRes = await request(app)
      .get(`/api/v1/audits/${auditId}/findings?severity=high`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminHighRes.status).toBe(200);
    expect(adminHighRes.body.data.pagination.total).toBe(1);
    expect(adminHighRes.body.data.items[0]?.ruleId).toBe('perf-lcp-slow');

    // Deterministic pagination without duplicate items
    const page1 = await request(app)
      .get(`/api/v1/audits/${auditId}/findings?page=1&limit=3`)
      .set('Authorization', `Bearer ${userAToken}`);
    const page2 = await request(app)
      .get(`/api/v1/audits/${auditId}/findings?page=2&limit=3`)
      .set('Authorization', `Bearer ${userAToken}`);
    const page1Ids = new Set(page1.body.data.items.map((f: { id: string }) => f.id));
    expect(page1.body.data.items).toHaveLength(3);
    expect(page2.body.data.items).toHaveLength(3);
    expect(page1.body.data.pagination.totalPages).toBe(2);
    for (const item of page2.body.data.items as Array<{ id: string }>) {
      expect(page1Ids.has(item.id)).toBe(false);
    }
  });

  it('clears stale performance metrics and findings when a retried scan returns null metrics', async () => {
    const runner = vi.fn().mockResolvedValue({
      finalUrl: 'https://retry.example.com/',
      httpStatus: 200,
      loadTimeMs: 400,
      pageTitle: 'Retry Page',
      redirectCount: 0,
      viewportsTested: ['1440x900'],
      blockedRequestCount: 0,
      consoleErrorCount: 0,
      performanceMetrics: null,
    });
    const app = createApp(env, { scannerOptions: { runner } });

    const audit = await Audit.create({
      userId: userAId,
      targetUrl: 'https://retry.example.com',
      normalizedUrl: 'https://retry.example.com/',
      hostname: 'retry.example.com',
      status: 'failed',
      scores: { overall: 52, performance: 52 },
      performanceMetrics: {
        ttfbMs: 1500,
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
      },
      summary: { totalFindings: 1, critical: 0, high: 0, medium: 1, low: 0, info: 0 },
    });
    await AuditFinding.create({
      auditId: audit._id,
      userId: userAId,
      category: 'performance',
      severity: 'medium',
      ruleId: 'perf-ttfb-slow',
      title: 'Stale finding',
      description: 'Old run finding',
      source: 'playwright',
    });

    const res = await request(app)
      .post(`/api/v1/audits/${audit._id.toString()}/scan`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(res.status).toBe(202);

    const completed = await waitForStatus(audit._id.toString(), 'completed');
    expect(completed.performanceMetrics).toBeNull();
    expect(completed.scores.performance).toBeNull();
    expect(completed.scores.overall).toBeNull();
    expect(completed.summary.totalFindings).toBe(0);
    expect(await AuditFinding.countDocuments({ auditId: audit._id })).toBe(0);
  });

  it('persists SEO metrics, averages overall score with performance + SEO, and serves GET /:id/findings?category=seo', async () => {
    const html = `<!doctype html>
<html>
  <head>
    <meta name="robots" content="noindex" />
    <title>Short</title>
  </head>
  <body>
    <img src="/hero.jpg" />
    <a href="/next"></a>
  </body>
</html>`;

    const runner = vi.fn().mockResolvedValue({
      finalUrl: 'https://seo.example.com/',
      httpStatus: 200,
      loadTimeMs: 420,
      pageTitle: 'Short',
      redirectCount: 0,
      viewportsTested: ['1440x900'],
      blockedRequestCount: 0,
      consoleErrorCount: 0,
      performanceMetrics: {
        ttfbMs: 250,
        fcpMs: 900,
        lcpMs: 1200,
        cls: 0.02,
        tbtMs: null,
        domContentLoadedMs: 800,
        loadEventMs: 1500,
        transferBytes: 300_000,
        decodedBytes: 500_000,
        requestCount: 10,
        renderBlockingScripts: 0,
        renderBlockingStylesheets: 0,
        largeResourceCount: 0,
        largestResourceBytes: null,
        largestResourceUrl: null,
        source: 'playwright' as const,
      },
      htmlContent: html,
      responseHeaders: { 'content-type': 'text/html; charset=utf-8' },
    });
    const app = createApp(env, { scannerOptions: { runner } });

    const createRes = await request(app)
      .post('/api/v1/audits')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ url: 'https://seo.example.com' });
    const auditId = createRes.body.data.audit.id as string;

    const startRes = await request(app)
      .post(`/api/v1/audits/${auditId}/scan`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(startRes.status).toBe(202);

    const completed = await waitForStatus(auditId, 'completed');
    expect(completed.scores.performance).toBe(100);
    expect(completed.scores.seo).not.toBeNull();
    expect(completed.scores.seo!).toBeLessThan(50);
    expect(completed.scores.overall).toBe(Math.round((100 + completed.scores.seo!) / 2));
    expect(completed.seoMetrics?.isIndexable).toBe(false);
    expect(completed.seoMetrics?.imagesMissingAlt).toBe(1);
    expect(completed.seoMetrics?.source).toBe('cheerio');

    // Non-owner blocked
    expect(
      (
        await request(app)
          .get(`/api/v1/audits/${auditId}/findings?category=seo`)
          .set('Authorization', `Bearer ${userBToken}`)
      ).status,
    ).toBe(403);

    // Owner fetches SEO findings
    const seoRes = await request(app)
      .get(`/api/v1/audits/${auditId}/findings?category=seo`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(seoRes.status).toBe(200);
    const ruleIds = seoRes.body.data.items.map((f: { ruleId: string }) => f.ruleId);
    expect(ruleIds).toEqual(
      expect.arrayContaining([
        'seo-noindex',
        'seo-title-length',
        'seo-missing-meta-description',
        'seo-missing-canonical',
        'seo-missing-h1',
        'seo-images-missing-alt',
        'seo-links-missing-text',
      ]),
    );
    expect(completed.summary.totalFindings).toBe(seoRes.body.data.pagination.total);
  });

  it('clears stale SEO metrics and findings when a retried scan returns no HTML', async () => {
    const runner = vi.fn().mockResolvedValue({
      finalUrl: 'https://retry-seo.example.com/',
      httpStatus: 200,
      loadTimeMs: 300,
      pageTitle: null,
      redirectCount: 0,
      viewportsTested: ['1440x900'],
      blockedRequestCount: 0,
      consoleErrorCount: 0,
      performanceMetrics: null,
      htmlContent: null,
    });
    const app = createApp(env, { scannerOptions: { runner } });

    const audit = await Audit.create({
      userId: userAId,
      targetUrl: 'https://retry-seo.example.com',
      normalizedUrl: 'https://retry-seo.example.com/',
      hostname: 'retry-seo.example.com',
      status: 'failed',
      scores: { overall: 60, seo: 60 },
      seoMetrics: {
        title: 'Old Title',
        titleLength: 9,
        metaDescription: null,
        metaDescriptionLength: null,
        canonicalUrl: null,
        canonicalMatchesPage: null,
        metaRobots: null,
        xRobotsTag: null,
        isIndexable: true,
        htmlLang: null,
        hasViewportMeta: false,
        h1Count: 0,
        headingCount: 0,
        skippedHeadingLevels: 0,
        imageCount: 0,
        imagesMissingAlt: 0,
        internalLinkCount: 0,
        externalLinkCount: 0,
        linksMissingText: 0,
        openGraphTagsCount: 0,
        hasTwitterCard: false,
        structuredDataCount: 0,
        structuredDataInvalidCount: 0,
        source: 'cheerio',
      },
      summary: { totalFindings: 1, critical: 0, high: 0, medium: 1, low: 0, info: 0 },
    });
    await AuditFinding.create({
      auditId: audit._id,
      userId: userAId,
      category: 'seo',
      severity: 'medium',
      ruleId: 'seo-missing-meta-description',
      title: 'Stale SEO finding',
      description: 'Old run SEO finding',
      source: 'cheerio',
    });

    const res = await request(app)
      .post(`/api/v1/audits/${audit._id.toString()}/scan`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(res.status).toBe(202);

    const completed = await waitForStatus(audit._id.toString(), 'completed');
    expect(completed.seoMetrics).toBeNull();
    expect(completed.scores.seo).toBeNull();
    expect(completed.scores.overall).toBeNull();
    expect(completed.summary.totalFindings).toBe(0);
    expect(await AuditFinding.countDocuments({ auditId: audit._id, category: 'seo' })).toBe(0);
  });

  it('skips SEO analysis for non-HTML responses (e.g. application/json)', async () => {
    const runner = vi.fn().mockResolvedValue({
      finalUrl: 'https://api.example.com/data.json',
      httpStatus: 200,
      loadTimeMs: 120,
      pageTitle: null,
      redirectCount: 0,
      viewportsTested: ['1440x900'],
      blockedRequestCount: 0,
      consoleErrorCount: 0,
      performanceMetrics: null,
      htmlContent: '<html><body><pre>{"ok":true}</pre></body></html>',
      responseHeaders: { 'content-type': 'application/json; charset=utf-8' },
    });
    const app = createApp(env, { scannerOptions: { runner } });

    const createRes = await request(app)
      .post('/api/v1/audits')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ url: 'https://api.example.com/data.json' });
    const auditId = createRes.body.data.audit.id as string;

    const startRes = await request(app)
      .post(`/api/v1/audits/${auditId}/scan`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(startRes.status).toBe(202);

    const completed = await waitForStatus(auditId, 'completed');
    expect(completed.seoMetrics).toBeNull();
    expect(completed.scores.seo).toBeNull();
    expect(completed.summary.totalFindings).toBe(0);
  });

  it('persists accessibility metrics, averages overall score across performance + SEO + accessibility, and serves GET /:id/findings?category=accessibility', async () => {
    const runner = vi.fn().mockResolvedValue({
      finalUrl: 'https://a11y-e2e.example.com/',
      httpStatus: 200,
      loadTimeMs: 410,
      pageTitle: 'A11y Page',
      redirectCount: 0,
      viewportsTested: ['1440x900'],
      blockedRequestCount: 0,
      consoleErrorCount: 0,
      performanceMetrics: {
        ttfbMs: 250,
        fcpMs: 900,
        lcpMs: 1200,
        cls: 0.02,
        tbtMs: null,
        domContentLoadedMs: 800,
        loadEventMs: 1500,
        transferBytes: 300_000,
        decodedBytes: 500_000,
        requestCount: 10,
        renderBlockingScripts: 0,
        renderBlockingStylesheets: 0,
        largeResourceCount: 0,
        largestResourceBytes: null,
        largestResourceUrl: null,
        source: 'playwright' as const,
      },
      htmlContent:
        '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Accessible SiteSage Test Page Title</title><meta name="description" content="A comprehensive test page for verifying accessibility, SEO, and performance scoring integration in SiteSage."><link rel="canonical" href="https://a11y-e2e.example.com/"><meta property="og:title" content="T"><meta property="og:description" content="D"><meta property="og:image" content="https://a11y-e2e.example.com/og.png"><meta name="twitter:card" content="summary"></head><body><h1>Accessible Heading</h1></body></html>',
      responseHeaders: { 'content-type': 'text/html; charset=utf-8' },
      accessibilityResults: {
        passCount: 20,
        incompleteCount: 1,
        inapplicableCount: 10,
        violations: [
          {
            id: 'button-name',
            impact: 'critical' as const,
            tags: ['wcag2a', 'wcag412'],
            description: 'Ensures buttons have discernible text.',
            help: 'Buttons must have discernible text',
            nodes: [{ html: '<button></button>', target: ['button.submit'] }],
          },
        ],
      },
    });
    const app = createApp(env, { scannerOptions: { runner } });

    const createRes = await request(app)
      .post('/api/v1/audits')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ url: 'https://a11y-e2e.example.com' });
    const auditId = createRes.body.data.audit.id as string;

    const startRes = await request(app)
      .post(`/api/v1/audits/${auditId}/scan`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(startRes.status).toBe(202);

    const completed = await waitForStatus(auditId, 'completed');
    expect(completed.scores.performance).toBe(100);
    expect(completed.scores.seo).toBe(100);
    expect(completed.scores.accessibility).toBe(80);
    expect(completed.scores.overall).toBe(Math.round((100 + 100 + 80) / 3));
    expect(completed.accessibilityMetrics?.violationCount).toBe(1);
    expect(completed.accessibilityMetrics?.criticalCount).toBe(1);
    expect(completed.accessibilityMetrics?.source).toBe('axe-core');
    expect(completed.summary.critical).toBe(1);
    expect(completed.summary.totalFindings).toBe(1);

    // Non-owner blocked
    expect(
      (
        await request(app)
          .get(`/api/v1/audits/${auditId}/findings?category=accessibility`)
          .set('Authorization', `Bearer ${userBToken}`)
      ).status,
    ).toBe(403);

    // Owner fetches accessibility findings
    const a11yRes = await request(app)
      .get(`/api/v1/audits/${auditId}/findings?category=accessibility`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(a11yRes.status).toBe(200);
    expect(a11yRes.body.data.items).toHaveLength(1);
    expect(a11yRes.body.data.items[0]?.ruleId).toBe('a11y-button-name');
    expect(a11yRes.body.data.items[0]?.severity).toBe('critical');
  });

  it('clears stale accessibility metrics and findings when a retried scan returns null accessibilityResults', async () => {
    const runner = vi.fn().mockResolvedValue({
      finalUrl: 'https://retry-a11y.example.com/',
      httpStatus: 200,
      loadTimeMs: 300,
      pageTitle: null,
      redirectCount: 0,
      viewportsTested: ['1440x900'],
      blockedRequestCount: 0,
      consoleErrorCount: 0,
      performanceMetrics: null,
      htmlContent: null,
      accessibilityResults: null,
    });
    const app = createApp(env, { scannerOptions: { runner } });

    const audit = await Audit.create({
      userId: userAId,
      targetUrl: 'https://retry-a11y.example.com',
      normalizedUrl: 'https://retry-a11y.example.com/',
      hostname: 'retry-a11y.example.com',
      status: 'failed',
      scores: { overall: 70, accessibility: 70 },
      accessibilityMetrics: {
        violationCount: 1,
        passCount: 10,
        incompleteCount: 0,
        inapplicableCount: 0,
        affectedNodesCount: 1,
        criticalCount: 1,
        seriousCount: 0,
        moderateCount: 0,
        minorCount: 0,
        wcagTagsDetected: ['wcag2a'],
        source: 'axe-core',
      },
      summary: { totalFindings: 1, critical: 1, high: 0, medium: 0, low: 0, info: 0 },
    });
    await AuditFinding.create({
      auditId: audit._id,
      userId: userAId,
      category: 'accessibility',
      severity: 'critical',
      ruleId: 'a11y-button-name',
      title: 'Stale a11y finding',
      description: 'Old run finding',
      source: 'axe-core',
    });

    const res = await request(app)
      .post(`/api/v1/audits/${audit._id.toString()}/scan`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(res.status).toBe(202);

    const completed = await waitForStatus(audit._id.toString(), 'completed');
    expect(completed.accessibilityMetrics).toBeNull();
    expect(completed.scores.accessibility).toBeNull();
    expect(completed.scores.overall).toBeNull();
    expect(completed.summary.totalFindings).toBe(0);
    expect(
      await AuditFinding.countDocuments({ auditId: audit._id, category: 'accessibility' }),
    ).toBe(0);
  });

  it('persists responsive metrics, averages overall score across 4 categories, and serves GET /:id/findings?category=responsive', async () => {
    const runner = vi.fn().mockResolvedValue({
      finalUrl: 'https://resp-e2e.example.com/',
      httpStatus: 200,
      loadTimeMs: 430,
      pageTitle: 'Resp Page',
      redirectCount: 0,
      viewportsTested: ['1440x900', '768x1024', '390x844'],
      blockedRequestCount: 0,
      consoleErrorCount: 0,
      performanceMetrics: {
        ttfbMs: 250,
        fcpMs: 900,
        lcpMs: 1200,
        cls: 0.02,
        tbtMs: null,
        domContentLoadedMs: 800,
        loadEventMs: 1500,
        transferBytes: 300_000,
        decodedBytes: 500_000,
        requestCount: 10,
        renderBlockingScripts: 0,
        renderBlockingStylesheets: 0,
        largeResourceCount: 0,
        largestResourceBytes: null,
        largestResourceUrl: null,
        source: 'playwright' as const,
      },
      htmlContent:
        '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Responsive SiteSage Test Page Title</title><meta name="description" content="A comprehensive test page for verifying responsive, accessibility, SEO, and performance scoring in SiteSage."><link rel="canonical" href="https://resp-e2e.example.com/"><meta property="og:title" content="T"><meta property="og:description" content="D"><meta property="og:image" content="https://resp-e2e.example.com/og.png"><meta name="twitter:card" content="summary"></head><body><h1>Responsive Heading</h1></body></html>',
      responseHeaders: { 'content-type': 'text/html; charset=utf-8' },
      accessibilityResults: {
        passCount: 20,
        incompleteCount: 0,
        inapplicableCount: 10,
        violations: [],
      },
      responsiveMetrics: {
        hasViewportMeta: true,
        viewportMetaDisablesZoom: false,
        viewports: [
          {
            viewport: '1440x900',
            width: 1440,
            height: 900,
            hasHorizontalOverflow: false,
            scrollWidth: 1440,
            innerWidth: 1440,
            overflowPixels: 0,
            overflowingElementsCount: 0,
            overflowingSampleSelector: null,
            smallTouchTargetsCount: 0,
            smallTextCount: 0,
            clippedImagesCount: 0,
          },
          {
            viewport: '768x1024',
            width: 768,
            height: 1024,
            hasHorizontalOverflow: false,
            scrollWidth: 768,
            innerWidth: 768,
            overflowPixels: 0,
            overflowingElementsCount: 0,
            overflowingSampleSelector: null,
            smallTouchTargetsCount: 0,
            smallTextCount: 0,
            clippedImagesCount: 0,
          },
          {
            viewport: '390x844',
            width: 390,
            height: 844,
            hasHorizontalOverflow: true,
            scrollWidth: 465,
            innerWidth: 390,
            overflowPixels: 75,
            overflowingElementsCount: 2,
            overflowingSampleSelector: 'div.wide-card',
            smallTouchTargetsCount: 0,
            smallTextCount: 0,
            clippedImagesCount: 0,
          },
        ],
        overflowViewportCount: 1,
        totalSmallTouchTargets: 0,
        totalSmallTextElements: 0,
        totalClippedImages: 0,
        source: 'playwright' as const,
      },
    });
    const app = createApp(env, { scannerOptions: { runner } });

    const createRes = await request(app)
      .post('/api/v1/audits')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ url: 'https://resp-e2e.example.com' });
    const auditId = createRes.body.data.audit.id as string;

    const startRes = await request(app)
      .post(`/api/v1/audits/${auditId}/scan`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(startRes.status).toBe(202);

    const completed = await waitForStatus(auditId, 'completed');
    expect(completed.scores.performance).toBe(100);
    expect(completed.scores.seo).toBe(100);
    expect(completed.scores.accessibility).toBe(100);
    expect(completed.scores.responsive).toBe(80);
    expect(completed.scores.overall).toBe(Math.round((100 + 100 + 100 + 80) / 4));
    expect(completed.scanMeta.viewportsTested).toEqual(['1440x900', '768x1024', '390x844']);
    expect(completed.responsiveMetrics?.overflowViewportCount).toBe(1);
    expect(completed.summary.high).toBe(1);
    expect(completed.summary.totalFindings).toBe(1);

    // Non-owner blocked
    expect(
      (
        await request(app)
          .get(`/api/v1/audits/${auditId}/findings?category=responsive`)
          .set('Authorization', `Bearer ${userBToken}`)
      ).status,
    ).toBe(403);

    // Owner fetches responsive findings
    const respRes = await request(app)
      .get(`/api/v1/audits/${auditId}/findings?category=responsive`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(respRes.status).toBe(200);
    expect(respRes.body.data.items).toHaveLength(1);
    expect(respRes.body.data.items[0]?.ruleId).toBe('resp-horizontal-overflow-390x844');
    expect(respRes.body.data.items[0]?.evidence.viewport).toBe('390x844');
  });

  it('clears stale responsive metrics and findings when a retried scan returns null responsiveMetrics', async () => {
    const runner = vi.fn().mockResolvedValue({
      finalUrl: 'https://retry-resp.example.com/',
      httpStatus: 200,
      loadTimeMs: 300,
      pageTitle: null,
      redirectCount: 0,
      viewportsTested: ['1440x900'],
      blockedRequestCount: 0,
      consoleErrorCount: 0,
      performanceMetrics: null,
      htmlContent: null,
      accessibilityResults: null,
      responsiveMetrics: null,
    });
    const app = createApp(env, { scannerOptions: { runner } });

    const audit = await Audit.create({
      userId: userAId,
      targetUrl: 'https://retry-resp.example.com',
      normalizedUrl: 'https://retry-resp.example.com/',
      hostname: 'retry-resp.example.com',
      status: 'failed',
      scores: { overall: 75, responsive: 75 },
      responsiveMetrics: {
        hasViewportMeta: false,
        viewportMetaDisablesZoom: false,
        viewports: [],
        overflowViewportCount: 0,
        totalSmallTouchTargets: 0,
        totalSmallTextElements: 0,
        totalClippedImages: 0,
        source: 'playwright',
      },
      summary: { totalFindings: 1, critical: 0, high: 1, medium: 0, low: 0, info: 0 },
    });
    await AuditFinding.create({
      auditId: audit._id,
      userId: userAId,
      category: 'responsive',
      severity: 'high',
      ruleId: 'resp-missing-viewport-meta',
      title: 'Stale responsive finding',
      description: 'Old run finding',
      source: 'playwright',
    });

    const res = await request(app)
      .post(`/api/v1/audits/${audit._id.toString()}/scan`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(res.status).toBe(202);

    const completed = await waitForStatus(audit._id.toString(), 'completed');
    expect(completed.responsiveMetrics).toBeNull();
    expect(completed.scores.responsive).toBeNull();
    expect(completed.scores.overall).toBeNull();
    expect(completed.summary.totalFindings).toBe(0);
    expect(await AuditFinding.countDocuments({ auditId: audit._id, category: 'responsive' })).toBe(
      0,
    );
  });
});
