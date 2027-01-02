import type { AuditDto } from '@sitesage/shared';
import mongoose from 'mongoose';
import type { AppEnv } from '../../config/env.js';
import { AppError } from '../../lib/errors.js';
import { assertOwnershipOrAdmin, type AuthenticatedActor } from '../../middleware/auth.js';
import { Audit, AuditFinding } from '../../models/index.js';
import { analyzeAccessibility } from '../analyzers/accessibility/accessibility.analyzer.js';
import { analyzePerformance } from '../analyzers/performance/performance.analyzer.js';
import { analyzeResponsive } from '../analyzers/responsive/responsive.analyzer.js';
import { analyzeSeo } from '../analyzers/seo/seo.analyzer.js';
import { toAuditDto } from '../audits/audits.service.js';
import {
  runIsolatedBrowserScan,
  type ScanRunnerFn,
  type ScanWorkerConfig,
} from './browser-worker.js';
import { SsrfBlockedError } from './ssrf-guard.js';

function sanitizeScanErrorMessage(err: unknown): string {
  if (err instanceof SsrfBlockedError) {
    return err.reason.slice(0, 1000);
  }
  if (err instanceof Error) {
    if (err.name === 'TimeoutError' || /timeout/i.test(err.message)) {
      return 'Target website timed out before finishing initial load.';
    }
    if (/Executable doesn't exist|browserType\.launch/i.test(err.message)) {
      return 'Scanner browser runtime is unavailable. Install Chromium via "npx playwright install chromium".';
    }
    if (/ERR_NAME_NOT_RESOLVED|ERR_CONNECTION_REFUSED|ERR_ABORTED/i.test(err.message)) {
      return 'Unable to reach the target website securely.';
    }
  }
  return 'Browser scan failed due to an unexpected error.';
}

export class ScanQueueLimiter {
  private active = 0;
  private readonly queue: Array<() => void> = [];

  constructor(private readonly maxConcurrent: number) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.maxConcurrent) {
      await new Promise<void>((resolve) => {
        this.queue.push(resolve);
      });
    }
    this.active += 1;
    try {
      return await task();
    } finally {
      this.active -= 1;
      const next = this.queue.shift();
      if (next) next();
    }
  }

  getActiveCount(): number {
    return this.active;
  }

  getQueuedCount(): number {
    return this.queue.length;
  }
}

export interface ScanOrchestratorOptions {
  runner?: ScanRunnerFn;
  workerConfig?: Partial<ScanWorkerConfig>;
}

export function createScanOrchestrator(env: AppEnv, options: ScanOrchestratorOptions = {}) {
  const runner = options.runner ?? runIsolatedBrowserScan;
  const limiter = new ScanQueueLimiter(env.SCANNER_MAX_CONCURRENT);
  const config: ScanWorkerConfig = {
    timeoutMs: env.SCANNER_TIMEOUT_MS,
    maxRedirects: env.SCANNER_MAX_REDIRECTS,
    disableChromiumSandbox: env.SCANNER_DISABLE_CHROMIUM_SANDBOX,
    ...options.workerConfig,
  };

  async function recomputeSummaryFromFindings(auditId: string) {
    const counts = await AuditFinding.aggregate<{ _id: string; count: number }>([
      { $match: { auditId: new mongoose.Types.ObjectId(auditId) } },
      { $group: { _id: '$severity', count: { $sum: 1 } } },
    ]);

    const summary = {
      totalFindings: 0,
      critical: 0,
      high: 0,
      medium: 0,
      low: 0,
      info: 0,
    };

    for (const row of counts) {
      if (row._id === 'critical') summary.critical = row.count;
      else if (row._id === 'high') summary.high = row.count;
      else if (row._id === 'medium') summary.medium = row.count;
      else if (row._id === 'low') summary.low = row.count;
      else if (row._id === 'info') summary.info = row.count;
      summary.totalFindings += row.count;
    }

    return summary;
  }

  async function executeScanJob(
    auditId: string,
    ownerUserId: string,
    normalizedUrl: string,
  ): Promise<void> {
    try {
      const result = await limiter.run(() => runner(normalizedUrl, config));

      const updateFields: Record<string, unknown> = {
        status: 'completed',
        completedAt: new Date(),
        errorMessage: null,
        scanMeta: {
          finalUrl: result.finalUrl,
          httpStatus: result.httpStatus,
          loadTimeMs: result.loadTimeMs,
          pageTitle: result.pageTitle,
          redirectCount: result.redirectCount,
          viewportsTested: result.viewportsTested,
        },
      };

      const currentAudit = await Audit.findById(auditId).select('scores').lean();
      let perfScore: number | null = null;
      let seoScore: number | null = null;
      let a11yScore: number | null = null;
      let respScore: number | null = null;

      if (result.performanceMetrics) {
        const perfAnalysis = analyzePerformance(result.performanceMetrics, result.finalUrl);
        updateFields.performanceMetrics = perfAnalysis.metrics;
        updateFields['scores.performance'] = perfAnalysis.score;
        perfScore = perfAnalysis.score;

        await AuditFinding.deleteMany({ auditId, category: 'performance' });
        if (perfAnalysis.findings.length > 0) {
          await AuditFinding.insertMany(
            perfAnalysis.findings.map((finding) => ({
              ...finding,
              auditId,
              userId: ownerUserId,
            })),
          );
        }
      } else {
        // Clear any stale performance telemetry/findings from prior runs when none were captured.
        updateFields.performanceMetrics = null;
        updateFields['scores.performance'] = null;
        await AuditFinding.deleteMany({ auditId, category: 'performance' });
      }

      const contentTypeHeader = result.responseHeaders
        ? Object.entries(result.responseHeaders).find(
            ([key]) => key.toLowerCase() === 'content-type',
          )?.[1]
        : undefined;
      const isHtmlResponse =
        !contentTypeHeader || /text\/html|application\/xhtml\+xml/i.test(contentTypeHeader);

      if (
        isHtmlResponse &&
        typeof result.htmlContent === 'string' &&
        result.htmlContent.trim().length > 0
      ) {
        const seoAnalysis = analyzeSeo(result.htmlContent, result.finalUrl, result.responseHeaders);
        updateFields.seoMetrics = seoAnalysis.metrics;
        updateFields['scores.seo'] = seoAnalysis.score;
        seoScore = seoAnalysis.score;

        await AuditFinding.deleteMany({ auditId, category: 'seo' });
        if (seoAnalysis.findings.length > 0) {
          await AuditFinding.insertMany(
            seoAnalysis.findings.map((finding) => ({
              ...finding,
              auditId,
              userId: ownerUserId,
            })),
          );
        }
      } else {
        // Clear any stale SEO telemetry/findings from prior runs when HTML was not captured.
        updateFields.seoMetrics = null;
        updateFields['scores.seo'] = null;
        await AuditFinding.deleteMany({ auditId, category: 'seo' });
      }

      // Overall score averages only non-null real category scores.
      if (isHtmlResponse && result.accessibilityResults) {
        const a11yAnalysis = analyzeAccessibility(result.accessibilityResults, result.finalUrl);
        updateFields.accessibilityMetrics = a11yAnalysis.metrics;
        updateFields['scores.accessibility'] = a11yAnalysis.score;
        a11yScore = a11yAnalysis.score;

        await AuditFinding.deleteMany({ auditId, category: 'accessibility' });
        if (a11yAnalysis.findings.length > 0) {
          await AuditFinding.insertMany(
            a11yAnalysis.findings.map((finding) => ({
              ...finding,
              auditId,
              userId: ownerUserId,
            })),
          );
        }
      } else {
        // Clear any stale accessibility telemetry/findings from prior runs.
        updateFields.accessibilityMetrics = null;
        updateFields['scores.accessibility'] = null;
        await AuditFinding.deleteMany({ auditId, category: 'accessibility' });
      }

      if (isHtmlResponse && result.responsiveMetrics) {
        const respAnalysis = analyzeResponsive(result.responsiveMetrics, result.finalUrl);
        updateFields.responsiveMetrics = respAnalysis.metrics;
        updateFields['scores.responsive'] = respAnalysis.score;
        respScore = respAnalysis.score;

        await AuditFinding.deleteMany({ auditId, category: 'responsive' });
        if (respAnalysis.findings.length > 0) {
          await AuditFinding.insertMany(
            respAnalysis.findings.map((finding) => ({
              ...finding,
              auditId,
              userId: ownerUserId,
            })),
          );
        }
      } else {
        // Clear any stale responsive telemetry/findings from prior runs.
        updateFields.responsiveMetrics = null;
        updateFields['scores.responsive'] = null;
        await AuditFinding.deleteMany({ auditId, category: 'responsive' });
      }

      const existingScores = [
        perfScore,
        seoScore,
        a11yScore,
        respScore,
        currentAudit?.scores.technical ?? null,
      ].filter((val): val is number => typeof val === 'number');

      updateFields['scores.overall'] =
        existingScores.length > 0
          ? Math.round(existingScores.reduce((acc, v) => acc + v, 0) / existingScores.length)
          : null;

      updateFields.summary = await recomputeSummaryFromFindings(auditId);

      await Audit.updateOne({ _id: auditId }, { $set: updateFields }, { runValidators: true });
    } catch (err) {
      await Audit.updateOne(
        { _id: auditId },
        {
          $set: {
            status: 'failed',
            completedAt: new Date(),
            errorMessage: sanitizeScanErrorMessage(err),
          },
        },
      );
    }
  }

  async function startAuditScan(
    actor: AuthenticatedActor,
    auditId: string,
    awaitCompletion = false,
  ): Promise<AuditDto> {
    const existing = await Audit.findById(auditId);
    if (!existing) {
      throw AppError.notFound('Audit not found.');
    }

    assertOwnershipOrAdmin(existing.userId.toString(), actor);

    // Atomically transition queued/failed -> running to prevent duplicate concurrent scans.
    const claimed = await Audit.findOneAndUpdate(
      { _id: auditId, status: { $in: ['queued', 'failed'] } },
      {
        $set: {
          status: 'running',
          startedAt: new Date(),
          completedAt: null,
          errorMessage: null,
        },
      },
      { returnDocument: 'after' },
    );

    if (!claimed) {
      throw AppError.conflict('This audit is already running or completed.');
    }

    const job = executeScanJob(
      claimed._id.toString(),
      claimed.userId.toString(),
      claimed.normalizedUrl,
    );
    if (awaitCompletion) {
      await job;
      const refreshed = await Audit.findById(claimed._id);
      return toAuditDto(refreshed ?? claimed);
    }

    // Fire-and-forget worker execution; errors are persisted cleanly in MongoDB.
    void job.catch((err) => {
      if (env.NODE_ENV !== 'test') {
        const reason = err instanceof Error ? err.message : 'Unknown persistence error';
        console.error(
          `[sitesage-scanner] Failed to persist scan outcome for ${auditId}: ${reason}`,
        );
      }
    });
    return toAuditDto(claimed);
  }

  return {
    startAuditScan,
    executeScanJob,
    limiter,
  };
}
