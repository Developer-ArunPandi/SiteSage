import type { AuditDto } from '@sitesage/shared';
import type { AppEnv } from '../../config/env.js';
import { AppError } from '../../lib/errors.js';
import { assertOwnershipOrAdmin, type AuthenticatedActor } from '../../middleware/auth.js';
import { Audit } from '../../models/index.js';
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

  async function executeScanJob(auditId: string, normalizedUrl: string): Promise<void> {
    try {
      const result = await limiter.run(() => runner(normalizedUrl, config));

      await Audit.updateOne(
        { _id: auditId },
        {
          $set: {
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
          },
        },
      );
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

    const job = executeScanJob(claimed._id.toString(), claimed.normalizedUrl);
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
