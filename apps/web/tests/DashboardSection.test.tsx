import type { AuditDto } from '@sitesage/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DashboardSection } from '@/components/dashboard/DashboardSection';
import { useDashboardStore } from '@/stores/dashboard-store';

function renderDashboard() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <DashboardSection />
    </QueryClientProvider>,
  );
}

const mockUser = {
  id: '507f1f77bcf86cd799439011',
  email: 'dev@example.com',
  name: 'Dev User',
  role: 'USER',
  isActive: true,
  lastLoginAt: null,
  createdAt: '2027-01-01T00:00:00.000Z',
  updatedAt: '2027-01-01T00:00:00.000Z',
};

const mockAudit: AuditDto = {
  id: '507f1f77bcf86cd799439022',
  userId: mockUser.id,
  targetUrl: 'https://example.com',
  normalizedUrl: 'https://example.com/',
  hostname: 'example.com',
  status: 'queued',
  scores: {
    overall: null,
    performance: null,
    seo: null,
    accessibility: null,
    responsive: null,
    technical: null,
  },
  summary: { totalFindings: 0, critical: 0, high: 0, medium: 0, low: 0, info: 0 },
  scanMeta: {
    finalUrl: null,
    httpStatus: null,
    loadTimeMs: null,
    pageTitle: null,
    redirectCount: 0,
    viewportsTested: [],
  },
  errorMessage: null,
  performanceMetrics: null,
  seoMetrics: null,
  accessibilityMetrics: null,
  responsiveMetrics: null,
  startedAt: null,
  completedAt: null,
  createdAt: '2027-01-01T03:00:00.000Z',
  updatedAt: '2027-01-01T03:00:00.000Z',
};

describe('DashboardSection', () => {
  beforeEach(() => {
    useDashboardStore.getState().resetFilters();
  });

  it('prompts sign-in when unauthenticated with zero fake metrics', async () => {
    renderDashboard();

    expect(await screen.findByText('Sign in to submit websites')).toBeInTheDocument();
    expect(screen.queryByText('Total Audits')).not.toBeInTheDocument();
  });

  it('shows service error state on non-401 session errors instead of sign-in prompt', async () => {
    globalThis.fetch = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            success: false,
            error: { code: 'INTERNAL_SERVER_ERROR', message: 'Backend unreachable.' },
          }),
          { status: 500 },
        ),
      ),
    );

    renderDashboard();

    expect(await screen.findByText('Dashboard service unavailable')).toBeInTheDocument();
    expect(screen.getByText('Backend unreachable.')).toBeInTheDocument();
    expect(screen.queryByText('Sign in to submit websites')).not.toBeInTheDocument();
  });

  it('shows delete error inside the confirmation dialog when deletion fails', async () => {
    const user = userEvent.setup();

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(
          new Response(JSON.stringify({ success: true, data: { user: mockUser } }), {
            status: 200,
          }),
        );
      }
      if (url.endsWith('/audits/stats')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              success: true,
              data: {
                totalAudits: 1,
                queued: 1,
                running: 0,
                completed: 0,
                failed: 0,
                averageOverallScore: null,
              },
            }),
            { status: 200 },
          ),
        );
      }
      if (init?.method === 'DELETE') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              success: false,
              error: { code: 'INTERNAL_SERVER_ERROR', message: 'Delete failed.' },
            }),
            { status: 500 },
          ),
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              items: [mockAudit],
              pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
            },
          }),
          { status: 200 },
        ),
      );
    });

    renderDashboard();
    expect(await screen.findByText('example.com')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete audit for example.com' }));
    await user.click(screen.getByRole('button', { name: 'Delete audit' }));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Delete failed.');
  });

  it('triggers a scan and displays real scan metadata inside Details dialog', async () => {
    const user = userEvent.setup();
    const scannedAudit: AuditDto = {
      ...mockAudit,
      status: 'completed',
      scores: {
        overall: 68,
        performance: 68,
        seo: null,
        accessibility: null,
        responsive: null,
        technical: null,
      },
      scanMeta: {
        finalUrl: 'https://example.com/',
        httpStatus: 200,
        loadTimeMs: 345,
        pageTitle: 'Example Domain',
        redirectCount: 0,
        viewportsTested: ['1440x900'],
      },
      performanceMetrics: {
        ttfbMs: 420,
        fcpMs: 1400,
        lcpMs: 3100,
        cls: 0.04,
        tbtMs: null,
        domContentLoadedMs: 1100,
        loadEventMs: 2100,
        transferBytes: 512000,
        decodedBytes: 900000,
        requestCount: 16,
        renderBlockingScripts: 1,
        renderBlockingStylesheets: 1,
        largeResourceCount: 0,
        largestResourceBytes: null,
        largestResourceUrl: null,
        source: 'playwright',
      },
    };
    let current: AuditDto = mockAudit;

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(
          new Response(JSON.stringify({ success: true, data: { user: mockUser } }), {
            status: 200,
          }),
        );
      }
      if (url.includes('/findings')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              success: true,
              data: {
                items: [
                  {
                    id: 'f1',
                    auditId: mockAudit.id,
                    userId: mockUser.id,
                    category: 'performance',
                    severity: 'medium',
                    ruleId: 'perf-lcp-slow',
                    title: 'Largest Contentful Paint needs improvement',
                    description: 'LCP measured 3100 ms.',
                    impact: 'Delays visible content.',
                    recommendation: 'Preload hero image.',
                    source: 'playwright',
                    evidence: {
                      selector: null,
                      snippet: null,
                      url: 'https://example.com/',
                      value: '3100 ms',
                      expected: '<= 2500 ms',
                      viewport: '1440x900',
                    },
                    explanation: null,
                    createdAt: '2027-01-01T03:00:00.000Z',
                    updatedAt: '2027-01-01T03:00:00.000Z',
                  },
                ],
                pagination: { page: 1, limit: 25, total: 1, totalPages: 1 },
              },
            }),
            { status: 200 },
          ),
        );
      }
      if (url.endsWith('/audits/stats')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              success: true,
              data: {
                totalAudits: 1,
                queued: current.status === 'queued' ? 1 : 0,
                running: 0,
                completed: current.status === 'completed' ? 1 : 0,
                failed: 0,
                averageOverallScore: current.scores.overall,
              },
            }),
            { status: 200 },
          ),
        );
      }
      if (url.endsWith('/scan') && init?.method === 'POST') {
        current = scannedAudit;
        return Promise.resolve(
          new Response(
            JSON.stringify({ success: true, data: { audit: { ...mockAudit, status: 'running' } } }),
            { status: 202 },
          ),
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              items: [current],
              pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
            },
          }),
          { status: 200 },
        ),
      );
    });

    renderDashboard();
    expect(await screen.findByText('example.com')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Run scan' }));
    expect(await screen.findByText('Scan started for example.com.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Details' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('200');
    expect(dialog).toHaveTextContent('345 ms');
    expect(dialog).toHaveTextContent('Example Domain');
    expect(dialog).toHaveTextContent('1440x900');
    expect(dialog).toHaveTextContent('68 / 100');
    expect(dialog).toHaveTextContent('playwright');
    expect(dialog).toHaveTextContent('3100 ms');
    expect(
      await screen.findByText('Largest Contentful Paint needs improvement'),
    ).toBeInTheDocument();
  });

  it('shows honest empty telemetry state and retryable findings error in PerformanceDetailsPanel', async () => {
    const user = userEvent.setup();
    const emptyTelemetryAudit: AuditDto = {
      ...mockAudit,
      status: 'completed',
      performanceMetrics: {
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
      },
    };
    let failFindings = true;

    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(
          new Response(JSON.stringify({ success: true, data: { user: mockUser } }), {
            status: 200,
          }),
        );
      }
      if (url.endsWith('/audits/stats')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              success: true,
              data: {
                totalAudits: 1,
                queued: 0,
                running: 0,
                completed: 1,
                failed: 0,
                averageOverallScore: null,
              },
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/findings')) {
        if (failFindings) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                success: false,
                error: { code: 'INTERNAL_SERVER_ERROR', message: 'Findings unavailable.' },
              }),
              { status: 500 },
            ),
          );
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              success: true,
              data: { items: [], pagination: { page: 1, limit: 25, total: 0, totalPages: 0 } },
            }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              items: [emptyTelemetryAudit],
              pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
            },
          }),
          { status: 200 },
        ),
      );
    });

    renderDashboard();
    expect(await screen.findByText('example.com')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Details' }));

    expect(await screen.findByText('Unable to load findings')).toBeInTheDocument();
    failFindings = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No performance metrics captured')).toBeInTheDocument();
    expect(screen.queryByText('No performance issues detected')).not.toBeInTheDocument();
  });

  it('displays SEO score, cheerio source badge, metrics, and live SEO findings', async () => {
    const user = userEvent.setup();
    const seoAudit: AuditDto = {
      ...mockAudit,
      status: 'completed',
      scores: {
        overall: 75,
        performance: null,
        seo: 75,
        accessibility: null,
        responsive: null,
        technical: null,
      },
      seoMetrics: {
        title: 'Example',
        titleLength: 7,
        metaDescription: null,
        metaDescriptionLength: 0,
        canonicalUrl: 'https://example.com/',
        canonicalMatchesPage: true,
        metaRobots: null,
        xRobotsTag: null,
        isIndexable: true,
        htmlLang: 'en',
        hasViewportMeta: true,
        h1Count: 1,
        headingCount: 2,
        skippedHeadingLevels: 0,
        imageCount: 2,
        imagesMissingAlt: 1,
        internalLinkCount: 3,
        externalLinkCount: 1,
        linksMissingText: 0,
        openGraphTagsCount: 2,
        hasTwitterCard: true,
        structuredDataCount: 1,
        structuredDataInvalidCount: 0,
        source: 'cheerio',
      },
    };

    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(
          new Response(JSON.stringify({ success: true, data: { user: mockUser } }), {
            status: 200,
          }),
        );
      }
      if (url.includes('category=seo')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              success: true,
              data: {
                items: [
                  {
                    id: 'seo1',
                    auditId: mockAudit.id,
                    userId: mockUser.id,
                    category: 'seo',
                    severity: 'medium',
                    ruleId: 'seo-missing-meta-description',
                    title: 'Missing meta description',
                    description: 'No meta description tag was found.',
                    impact: 'Reduced CTR.',
                    recommendation: 'Add a unique meta description.',
                    source: 'cheerio',
                    evidence: {
                      selector: 'meta[name="description"]',
                      snippet: null,
                      url: 'https://example.com/',
                      value: 'Missing',
                      expected: '50–160 characters',
                      viewport: '1440x900',
                    },
                    explanation: null,
                    createdAt: '2027-01-01T03:00:00.000Z',
                    updatedAt: '2027-01-01T03:00:00.000Z',
                  },
                ],
                pagination: { page: 1, limit: 25, total: 1, totalPages: 1 },
              },
            }),
            { status: 200 },
          ),
        );
      }
      if (url.endsWith('/audits/stats')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              success: true,
              data: {
                totalAudits: 1,
                queued: 0,
                running: 0,
                completed: 1,
                failed: 0,
                averageOverallScore: 75,
              },
            }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              items: [seoAudit],
              pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
            },
          }),
          { status: 200 },
        ),
      );
    });

    renderDashboard();
    expect(await screen.findByText('example.com')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Details' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('SEO Audit');
    expect(dialog).toHaveTextContent('cheerio');
    expect(dialog).toHaveTextContent('75 / 100');
    expect(dialog).toHaveTextContent('7 chars');
    expect(await screen.findByText('Missing meta description')).toBeInTheDocument();
  });

  it('displays Accessibility score, axe-core badge, WCAG tags, and live accessibility findings', async () => {
    const user = userEvent.setup();
    const a11yAudit: AuditDto = {
      ...mockAudit,
      status: 'completed',
      scores: {
        overall: 80,
        performance: null,
        seo: null,
        accessibility: 80,
        responsive: null,
        technical: null,
      },
      accessibilityMetrics: {
        violationCount: 1,
        passCount: 18,
        incompleteCount: 1,
        inapplicableCount: 5,
        affectedNodesCount: 2,
        criticalCount: 1,
        seriousCount: 0,
        moderateCount: 0,
        minorCount: 0,
        wcagTagsDetected: ['wcag2a', 'wcag412'],
        source: 'axe-core',
      },
    };

    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(
          new Response(JSON.stringify({ success: true, data: { user: mockUser } }), {
            status: 200,
          }),
        );
      }
      if (url.includes('category=accessibility')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              success: true,
              data: {
                items: [
                  {
                    id: 'a11y1',
                    auditId: mockAudit.id,
                    userId: mockUser.id,
                    category: 'accessibility',
                    severity: 'critical',
                    ruleId: 'a11y-button-name',
                    title: 'Buttons must have discernible text',
                    description: 'Ensures buttons have discernible text. Affected elements: 2.',
                    impact: 'critical impact (wcag2a, wcag412).',
                    recommendation: 'Add visible text or aria-label.',
                    source: 'axe-core',
                    evidence: {
                      selector: 'button.icon-only',
                      snippet: '<button class="icon-only"></button>',
                      url: 'https://example.com/',
                      value: '2 affected node(s)',
                      expected: '0 violations',
                      viewport: '1440x900',
                    },
                    explanation: null,
                    createdAt: '2027-01-01T03:00:00.000Z',
                    updatedAt: '2027-01-01T03:00:00.000Z',
                  },
                ],
                pagination: { page: 1, limit: 25, total: 1, totalPages: 1 },
              },
            }),
            { status: 200 },
          ),
        );
      }
      if (url.endsWith('/audits/stats')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              success: true,
              data: {
                totalAudits: 1,
                queued: 0,
                running: 0,
                completed: 1,
                failed: 0,
                averageOverallScore: 80,
              },
            }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              items: [a11yAudit],
              pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
            },
          }),
          { status: 200 },
        ),
      );
    });

    renderDashboard();
    expect(await screen.findByText('example.com')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Details' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Accessibility Audit');
    expect(dialog).toHaveTextContent('axe-core');
    expect(dialog).toHaveTextContent('80 / 100');
    expect(dialog).toHaveTextContent('wcag2a');
    expect(dialog).toHaveTextContent('button.icon-only');
    expect(await screen.findByText('Buttons must have discernible text')).toBeInTheDocument();
  });

  it('displays Responsive score, multi-viewport overflow badges, and live responsive findings', async () => {
    const user = userEvent.setup();
    const respAudit: AuditDto = {
      ...mockAudit,
      status: 'completed',
      scores: {
        overall: 80,
        performance: null,
        seo: null,
        accessibility: null,
        responsive: 80,
        technical: null,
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
            viewport: '390x844',
            width: 390,
            height: 844,
            hasHorizontalOverflow: true,
            scrollWidth: 475,
            innerWidth: 390,
            overflowPixels: 85,
            overflowingElementsCount: 2,
            overflowingSampleSelector: 'div.wide-card',
            smallTouchTargetsCount: 1,
            smallTextCount: 0,
            clippedImagesCount: 0,
          },
        ],
        overflowViewportCount: 1,
        totalSmallTouchTargets: 1,
        totalSmallTextElements: 0,
        totalClippedImages: 0,
        source: 'playwright',
      },
    };

    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(
          new Response(JSON.stringify({ success: true, data: { user: mockUser } }), {
            status: 200,
          }),
        );
      }
      if (url.includes('category=responsive')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              success: true,
              data: {
                items: [
                  {
                    id: 'resp1',
                    auditId: mockAudit.id,
                    userId: mockUser.id,
                    category: 'responsive',
                    severity: 'high',
                    ruleId: 'resp-horizontal-overflow-390x844',
                    title: 'Horizontal overflow at 390x844',
                    description: 'Document scrollWidth (475px) exceeds innerWidth (390px) by 85px.',
                    impact: 'Users must pan sideways.',
                    recommendation: 'Replace fixed widths with max-width: 100%.',
                    source: 'playwright',
                    evidence: {
                      selector: 'div.wide-card',
                      snippet: null,
                      url: 'https://example.com/',
                      value: '+85px overflow',
                      expected: 'scrollWidth <= 390px',
                      viewport: '390x844',
                    },
                    explanation: null,
                    createdAt: '2027-01-01T03:00:00.000Z',
                    updatedAt: '2027-01-01T03:00:00.000Z',
                  },
                ],
                pagination: { page: 1, limit: 25, total: 1, totalPages: 1 },
              },
            }),
            { status: 200 },
          ),
        );
      }
      if (url.endsWith('/audits/stats')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              success: true,
              data: {
                totalAudits: 1,
                queued: 0,
                running: 0,
                completed: 1,
                failed: 0,
                averageOverallScore: 80,
              },
            }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              items: [respAudit],
              pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
            },
          }),
          { status: 200 },
        ),
      );
    });

    renderDashboard();
    expect(await screen.findByText('example.com')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Details' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Responsive Inspection');
    expect(dialog).toHaveTextContent('80 / 100');
    expect(dialog).toHaveTextContent('1440x900');
    expect(dialog).toHaveTextContent('OK');
    expect(dialog).toHaveTextContent('390x844');
    expect(dialog).toHaveTextContent('+85px');
    expect(await screen.findByText('Horizontal overflow at 390x844')).toBeInTheDocument();
    expect(dialog).toHaveTextContent('div.wide-card');
  });

  it('validates URLs client-side, submits a valid URL, inspects details, and deletes audit', async () => {
    const user = userEvent.setup();
    let storedAudits = [mockAudit];

    globalThis.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(
          new Response(JSON.stringify({ success: true, data: { user: mockUser } }), {
            status: 200,
          }),
        );
      }
      if (url.endsWith('/audits/stats')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              success: true,
              data: {
                totalAudits: storedAudits.length,
                queued: storedAudits.length,
                running: 0,
                completed: 0,
                failed: 0,
                averageOverallScore: null,
              },
            }),
            { status: 200 },
          ),
        );
      }
      if (url.includes('/audits') && init?.method === 'POST') {
        const created = {
          ...mockAudit,
          id: '507f1f77bcf86cd799439033',
          hostname: 'docs.example.com',
          normalizedUrl: 'https://docs.example.com/',
        };
        storedAudits = [created, ...storedAudits];
        return Promise.resolve(
          new Response(JSON.stringify({ success: true, data: { audit: created } }), {
            status: 201,
          }),
        );
      }
      if (url.includes('/audits/') && init?.method === 'DELETE') {
        storedAudits = storedAudits.filter((a) => !url.endsWith(a.id));
        return Promise.resolve(
          new Response(
            JSON.stringify({ success: true, data: { deleted: true, id: mockAudit.id } }),
            {
              status: 200,
            },
          ),
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              items: storedAudits,
              pagination: { page: 1, limit: 10, total: storedAudits.length, totalPages: 1 },
            },
          }),
          { status: 200 },
        ),
      );
    });

    renderDashboard();

    expect(await screen.findByText('example.com')).toBeInTheDocument();

    // Reject localhost client-side
    const urlInput = screen.getByLabelText('Website URL');
    await user.type(urlInput, 'http://localhost:3000');
    await user.click(screen.getByRole('button', { name: 'Submit URL' }));
    expect(
      await screen.findByText(
        'Localhost, private network, and link-local destinations are not allowed.',
      ),
    ).toBeInTheDocument();

    // Submit valid public URL
    await user.clear(urlInput);
    await user.type(urlInput, 'https://docs.example.com');
    await user.click(screen.getByRole('button', { name: 'Submit URL' }));
    expect(await screen.findByText('Queued audit for docs.example.com.')).toBeInTheDocument();

    // Open details modal
    const detailButtons = screen.getAllByRole('button', { name: 'Details' });
    await user.click(detailButtons[0]!);
    expect(await screen.findByText('Pending scan')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));

    // Delete audit with confirmation dialog and verify row disappears
    await user.click(screen.getByRole('button', { name: 'Delete audit for example.com' }));
    expect(await screen.findByText('Delete audit?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete audit' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(screen.queryByText('example.com')).not.toBeInTheDocument());
  });
});
