import type { AuditDto } from '@sitesage/shared';
import { useQuery } from '@tanstack/react-query';
import { MonitorSmartphone } from 'lucide-react';
import {
  Badge,
  EmptyState,
  ErrorState,
  LoadingState,
  Separator,
  SeverityBadge,
} from '@/components/ui';
import { fetchAuditFindings } from '@/lib/audits-api';

function getScoreBadgeVariant(score: number | null): 'outline' | 'success' | 'warning' | 'danger' {
  if (score === null) return 'outline';
  if (score >= 90) return 'success';
  if (score >= 50) return 'warning';
  return 'danger';
}

export function ResponsiveDetailsPanel({ audit }: { audit: AuditDto }) {
  const metrics = audit.responsiveMetrics;
  const score = audit.scores.responsive;

  const findingsQuery = useQuery({
    queryKey: ['audits', audit.id, 'findings', 'responsive'],
    queryFn: () => fetchAuditFindings(audit.id, { category: 'responsive', limit: 25 }),
    enabled: audit.status === 'completed',
    retry: false,
  });

  if (!metrics && score === null) {
    return null;
  }

  const findings = findingsQuery.data?.items ?? [];
  const totalFindings = findingsQuery.data?.pagination.total ?? 0;
  const hasViewports = metrics !== null && metrics.viewports.length > 0;

  return (
    <div className="space-y-4 pt-2">
      <Separator />
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <MonitorSmartphone className="h-4 w-4 text-primary dark:text-accent" aria-hidden="true" />
          Responsive Inspection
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
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <div className="rounded-md border border-border bg-background/60 p-2.5">
              <div className="text-muted-foreground">Viewport Meta</div>
              <div className="mt-0.5 font-mono font-semibold">
                {metrics.hasViewportMeta === null
                  ? '—'
                  : metrics.hasViewportMeta
                    ? 'Present'
                    : 'Missing'}
              </div>
            </div>
            <div className="rounded-md border border-border bg-background/60 p-2.5">
              <div className="text-muted-foreground">Pinch Zoom</div>
              <div className="mt-0.5 font-mono font-semibold">
                {metrics.viewportMetaDisablesZoom === null
                  ? '—'
                  : metrics.viewportMetaDisablesZoom
                    ? 'Disabled'
                    : 'Allowed'}
              </div>
            </div>
            <div className="rounded-md border border-border bg-background/60 p-2.5">
              <div className="text-muted-foreground">Small Targets</div>
              <div className="mt-0.5 font-mono font-semibold">
                {metrics.totalSmallTouchTargets !== null ? metrics.totalSmallTouchTargets : '—'}
              </div>
            </div>
            <div className="rounded-md border border-border bg-background/60 p-2.5">
              <div className="text-muted-foreground">Clipped Images</div>
              <div className="mt-0.5 font-mono font-semibold">
                {metrics.totalClippedImages !== null ? metrics.totalClippedImages : '—'}
              </div>
            </div>
          </div>

          {hasViewports && (
            <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-3">
              {metrics.viewports.map((vp) => (
                <div
                  key={vp.viewport}
                  className="rounded-md border border-border bg-background/60 p-2.5 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-foreground">{vp.viewport}</span>
                    <Badge
                      variant={vp.hasHorizontalOverflow ? 'danger' : 'success'}
                      className="font-mono text-[10px]"
                    >
                      {vp.hasHorizontalOverflow ? `+${vp.overflowPixels}px` : 'OK'}
                    </Badge>
                  </div>
                  <div className="text-[11px] text-muted-foreground font-mono">
                    Targets: {vp.smallTouchTargetsCount} · Text &lt;12px: {vp.smallTextCount}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {audit.status === 'completed' && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Responsive Findings
            </div>
            {totalFindings > findings.length && (
              <span className="text-[11px] text-muted-foreground font-mono">
                Showing {findings.length} of {totalFindings}
              </span>
            )}
          </div>
          {findingsQuery.isPending && (
            <LoadingState
              title="Loading responsive findings..."
              description="Fetching multi-viewport evidence from the API."
              className="p-4"
            />
          )}
          {findingsQuery.isError && (
            <ErrorState
              title="Unable to load responsive findings"
              description="Could not retrieve responsive findings for this audit."
              onRetry={() => void findingsQuery.refetch()}
              className="p-4"
            />
          )}
          {!findingsQuery.isPending && !findingsQuery.isError && findings.length === 0 && (
            <EmptyState
              title={
                hasViewports ? 'No responsive issues detected' : 'No viewport telemetry captured'
              }
              description={
                hasViewports
                  ? 'All tested viewports rendered without overflow or sizing violations.'
                  : 'Viewport layout checks were unavailable for this scan.'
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
                  <div className="font-mono text-[11px] text-foreground/90">
                    Viewport: {finding.evidence.viewport ?? '—'} · Measured:{' '}
                    {finding.evidence.value ?? '—'}
                  </div>
                  {finding.evidence.selector && (
                    <div className="font-mono text-[11px] text-muted-foreground break-all">
                      Selector: {finding.evidence.selector}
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
