import type { AuditDto } from '@sitesage/shared';
import { useQuery } from '@tanstack/react-query';
import { Accessibility } from 'lucide-react';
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

export function AccessibilityDetailsPanel({ audit }: { audit: AuditDto }) {
  const metrics = audit.accessibilityMetrics;
  const score = audit.scores.accessibility;

  const findingsQuery = useQuery({
    queryKey: ['audits', audit.id, 'findings', 'accessibility'],
    queryFn: () => fetchAuditFindings(audit.id, { category: 'accessibility', limit: 25 }),
    enabled: audit.status === 'completed',
    retry: false,
  });

  if (!metrics && score === null) {
    return null;
  }

  const findings = findingsQuery.data?.items ?? [];
  const totalFindings = findingsQuery.data?.pagination.total ?? 0;
  const hasEvaluatedRules =
    metrics !== null && ((metrics.violationCount ?? 0) > 0 || (metrics.passCount ?? 0) > 0);

  return (
    <div className="space-y-4 pt-2">
      <Separator />
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <Accessibility className="h-4 w-4 text-primary dark:text-accent" aria-hidden="true" />
          Accessibility Audit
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
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <div className="rounded-md border border-border bg-background/60 p-2.5">
              <div className="text-muted-foreground">Violations</div>
              <div className="mt-0.5 font-mono font-semibold">
                {metrics.violationCount !== null ? metrics.violationCount : '—'}
              </div>
            </div>
            <div className="rounded-md border border-border bg-background/60 p-2.5">
              <div className="text-muted-foreground">Affected Nodes</div>
              <div className="mt-0.5 font-mono font-semibold">
                {metrics.affectedNodesCount !== null ? metrics.affectedNodesCount : '—'}
              </div>
            </div>
            <div className="rounded-md border border-border bg-background/60 p-2.5">
              <div className="text-muted-foreground">Passed Rules</div>
              <div className="mt-0.5 font-mono font-semibold">
                {metrics.passCount !== null ? metrics.passCount : '—'}
              </div>
            </div>
            <div className="rounded-md border border-border bg-background/60 p-2.5">
              <div className="text-muted-foreground">Needs Review</div>
              <div className="mt-0.5 font-mono font-semibold">
                {metrics.incompleteCount !== null ? metrics.incompleteCount : '—'}
              </div>
            </div>
            <div className="rounded-md border border-border bg-background/60 p-2.5">
              <div className="text-muted-foreground">Critical</div>
              <div className="mt-0.5 font-mono font-semibold">
                {metrics.criticalCount !== null ? metrics.criticalCount : '—'}
              </div>
            </div>
            <div className="rounded-md border border-border bg-background/60 p-2.5">
              <div className="text-muted-foreground">Serious</div>
              <div className="mt-0.5 font-mono font-semibold">
                {metrics.seriousCount !== null ? metrics.seriousCount : '—'}
              </div>
            </div>
            <div className="rounded-md border border-border bg-background/60 p-2.5">
              <div className="text-muted-foreground">Moderate</div>
              <div className="mt-0.5 font-mono font-semibold">
                {metrics.moderateCount !== null ? metrics.moderateCount : '—'}
              </div>
            </div>
            <div className="rounded-md border border-border bg-background/60 p-2.5">
              <div className="text-muted-foreground">Minor</div>
              <div className="mt-0.5 font-mono font-semibold">
                {metrics.minorCount !== null ? metrics.minorCount : '—'}
              </div>
            </div>
          </div>

          {metrics.wcagTagsDetected.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {metrics.wcagTagsDetected.map((tag) => (
                <Badge key={tag} variant="outline" className="font-mono text-[10px]">
                  {tag}
                </Badge>
              ))}
            </div>
          )}
        </div>
      )}

      {audit.status === 'completed' && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Accessibility Findings
            </div>
            {totalFindings > findings.length && (
              <span className="text-[11px] text-muted-foreground font-mono">
                Showing {findings.length} of {totalFindings}
              </span>
            )}
          </div>
          {findingsQuery.isPending && (
            <LoadingState
              title="Loading accessibility findings..."
              description="Fetching WCAG evidence from the API."
              className="p-4"
            />
          )}
          {findingsQuery.isError && (
            <ErrorState
              title="Unable to load accessibility findings"
              description="Could not retrieve accessibility findings for this audit."
              onRetry={() => void findingsQuery.refetch()}
              className="p-4"
            />
          )}
          {!findingsQuery.isPending && !findingsQuery.isError && findings.length === 0 && (
            <EmptyState
              title={
                hasEvaluatedRules
                  ? 'No accessibility violations detected'
                  : 'No accessibility data captured'
              }
              description={
                hasEvaluatedRules
                  ? 'All evaluated axe-core WCAG rules passed on this page.'
                  : 'axe-core could not evaluate accessibility rules on this scan.'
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
                  {finding.evidence.selector && (
                    <div className="font-mono text-[11px] text-foreground/90 break-all">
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
