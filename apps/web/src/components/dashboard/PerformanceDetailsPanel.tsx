import type { AuditDto } from '@sitesage/shared';
import { useQuery } from '@tanstack/react-query';
import { Gauge } from 'lucide-react';
import {
  Badge,
  EmptyState,
  ErrorState,
  LoadingState,
  Separator,
  SeverityBadge,
} from '@/components/ui';
import { fetchAuditFindings } from '@/lib/audits-api';

function formatMs(value: number | null): string {
  return value !== null ? `${value} ms` : '—';
}

function formatBytes(bytes: number | null): string {
  if (bytes === null) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getScoreBadgeVariant(score: number | null): 'outline' | 'success' | 'warning' | 'danger' {
  if (score === null) return 'outline';
  if (score >= 90) return 'success';
  if (score >= 50) return 'warning';
  return 'danger';
}

export function PerformanceDetailsPanel({ audit }: { audit: AuditDto }) {
  const metrics = audit.performanceMetrics;
  const score = audit.scores.performance;

  const findingsQuery = useQuery({
    queryKey: ['audits', audit.id, 'findings', 'performance'],
    queryFn: () => fetchAuditFindings(audit.id, { category: 'performance', limit: 25 }),
    enabled: audit.status === 'completed',
    retry: false,
  });

  if (!metrics && score === null) {
    return null;
  }

  const findings = findingsQuery.data?.items ?? [];
  const totalFindings = findingsQuery.data?.pagination.total ?? 0;
  const hasMeasuredMetric =
    metrics !== null &&
    [
      metrics.lcpMs,
      metrics.cls,
      metrics.fcpMs,
      metrics.ttfbMs,
      metrics.tbtMs,
      metrics.domContentLoadedMs,
      metrics.loadEventMs,
      metrics.transferBytes,
      metrics.requestCount,
    ].some((value) => value !== null);

  return (
    <div className="space-y-4 pt-2">
      <Separator />
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <Gauge className="h-4 w-4 text-primary dark:text-accent" aria-hidden="true" />
          Performance Audit
        </div>
        <div className="flex items-center gap-2">
          {metrics && (
            <Badge variant="outline" className="font-mono text-[10px] uppercase">
              {metrics.source}
            </Badge>
          )}
          <Badge variant={getScoreBadgeVariant(score)} className="font-mono">
            {score !== null ? `${score} / 100` : 'No score'}
          </Badge>
        </div>
      </div>

      {metrics && (
        <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
          <div className="rounded-md border border-border bg-background/60 p-2.5">
            <div className="text-muted-foreground">LCP</div>
            <div className="mt-0.5 font-mono font-semibold">{formatMs(metrics.lcpMs)}</div>
          </div>
          <div className="rounded-md border border-border bg-background/60 p-2.5">
            <div className="text-muted-foreground">CLS</div>
            <div className="mt-0.5 font-mono font-semibold">
              {metrics.cls !== null ? metrics.cls : '—'}
            </div>
          </div>
          <div className="rounded-md border border-border bg-background/60 p-2.5">
            <div className="text-muted-foreground">FCP</div>
            <div className="mt-0.5 font-mono font-semibold">{formatMs(metrics.fcpMs)}</div>
          </div>
          <div className="rounded-md border border-border bg-background/60 p-2.5">
            <div className="text-muted-foreground">TTFB</div>
            <div className="mt-0.5 font-mono font-semibold">{formatMs(metrics.ttfbMs)}</div>
          </div>
          <div className="rounded-md border border-border bg-background/60 p-2.5">
            <div className="text-muted-foreground">Transfer</div>
            <div className="mt-0.5 font-mono font-semibold">
              {formatBytes(metrics.transferBytes)}
            </div>
          </div>
          <div className="rounded-md border border-border bg-background/60 p-2.5">
            <div className="text-muted-foreground">Requests</div>
            <div className="mt-0.5 font-mono font-semibold">
              {metrics.requestCount !== null ? metrics.requestCount : '—'}
            </div>
          </div>
          <div className="rounded-md border border-border bg-background/60 p-2.5">
            <div className="text-muted-foreground">DOM Ready</div>
            <div className="mt-0.5 font-mono font-semibold">
              {formatMs(metrics.domContentLoadedMs)}
            </div>
          </div>
          <div className="rounded-md border border-border bg-background/60 p-2.5">
            <div className="text-muted-foreground">Load Event</div>
            <div className="mt-0.5 font-mono font-semibold">{formatMs(metrics.loadEventMs)}</div>
          </div>
          {metrics.tbtMs !== null && (
            <div className="rounded-md border border-border bg-background/60 p-2.5">
              <div className="text-muted-foreground">TBT</div>
              <div className="mt-0.5 font-mono font-semibold">{formatMs(metrics.tbtMs)}</div>
            </div>
          )}
        </div>
      )}

      {audit.status === 'completed' && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Performance Findings
            </div>
            {totalFindings > findings.length && (
              <span className="text-[11px] text-muted-foreground font-mono">
                Showing {findings.length} of {totalFindings}
              </span>
            )}
          </div>
          {findingsQuery.isPending && (
            <LoadingState
              title="Loading findings..."
              description="Fetching performance evidence from the API."
              className="p-4"
            />
          )}
          {findingsQuery.isError && (
            <ErrorState
              title="Unable to load findings"
              description="Could not retrieve performance findings for this audit."
              onRetry={() => void findingsQuery.refetch()}
              className="p-4"
            />
          )}
          {!findingsQuery.isPending && !findingsQuery.isError && findings.length === 0 && (
            <EmptyState
              title={
                hasMeasuredMetric
                  ? 'No performance issues detected'
                  : 'No performance metrics captured'
              }
              description={
                hasMeasuredMetric
                  ? 'All measured performance metrics met their recommended thresholds.'
                  : 'The browser did not report usable performance telemetry for this scan.'
              }
              className="p-4"
            />
          )}
          {!findingsQuery.isPending && !findingsQuery.isError && findings.length > 0 && (
            <ul className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {findings.map((finding) => (
                <li
                  key={finding.id}
                  className="rounded-md border border-border bg-background/60 p-3 space-y-1.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">{finding.title}</span>
                    <SeverityBadge severity={finding.severity} />
                  </div>
                  <p className="text-muted-foreground">{finding.description}</p>
                  {(finding.evidence.value || finding.evidence.expected) && (
                    <div className="font-mono text-[11px] text-foreground/90">
                      Measured: {finding.evidence.value ?? '—'} · Target:{' '}
                      {finding.evidence.expected ?? '—'}
                    </div>
                  )}
                  <p className="text-muted-foreground">
                    <span className="font-medium text-foreground">Fix:</span>{' '}
                    {finding.recommendation}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
