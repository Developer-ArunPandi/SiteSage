import type { AuditDto } from '@sitesage/shared';
import { useQuery } from '@tanstack/react-query';
import { SearchCheck } from 'lucide-react';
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

export function SeoDetailsPanel({ audit }: { audit: AuditDto }) {
  const metrics = audit.seoMetrics;
  const score = audit.scores.seo;

  const findingsQuery = useQuery({
    queryKey: ['audits', audit.id, 'findings', 'seo'],
    queryFn: () => fetchAuditFindings(audit.id, { category: 'seo', limit: 25 }),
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
      metrics.titleLength,
      metrics.metaDescriptionLength,
      metrics.isIndexable,
      metrics.h1Count,
      metrics.imageCount,
      metrics.htmlLang,
    ].some((value) => value !== null);

  return (
    <div className="space-y-4 pt-2">
      <Separator />
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <SearchCheck className="h-4 w-4 text-primary dark:text-accent" aria-hidden="true" />
          SEO Audit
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
        <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
          <div className="rounded-md border border-border bg-background/60 p-2.5">
            <div className="text-muted-foreground">Indexable</div>
            <div className="mt-0.5 font-mono font-semibold">
              {metrics.isIndexable === null ? '—' : metrics.isIndexable ? 'Yes' : 'No (noindex)'}
            </div>
          </div>
          <div className="rounded-md border border-border bg-background/60 p-2.5">
            <div className="text-muted-foreground">Title Length</div>
            <div className="mt-0.5 font-mono font-semibold">
              {metrics.titleLength !== null ? `${metrics.titleLength} chars` : '—'}
            </div>
          </div>
          <div className="rounded-md border border-border bg-background/60 p-2.5">
            <div className="text-muted-foreground">Meta Desc</div>
            <div className="mt-0.5 font-mono font-semibold">
              {metrics.metaDescriptionLength !== null
                ? `${metrics.metaDescriptionLength} chars`
                : '—'}
            </div>
          </div>
          <div className="rounded-md border border-border bg-background/60 p-2.5">
            <div className="text-muted-foreground">H1 Count</div>
            <div className="mt-0.5 font-mono font-semibold">
              {metrics.h1Count !== null ? metrics.h1Count : '—'}
            </div>
          </div>
          <div className="rounded-md border border-border bg-background/60 p-2.5">
            <div className="text-muted-foreground">Canonical</div>
            <div className="mt-0.5 font-mono font-semibold">
              {metrics.canonicalUrl === null
                ? 'Missing'
                : metrics.canonicalMatchesPage === true
                  ? 'Self'
                  : 'Different'}
            </div>
          </div>
          <div className="rounded-md border border-border bg-background/60 p-2.5">
            <div className="text-muted-foreground">HTML Lang</div>
            <div className="mt-0.5 font-mono font-semibold">{metrics.htmlLang ?? '—'}</div>
          </div>
          <div className="rounded-md border border-border bg-background/60 p-2.5">
            <div className="text-muted-foreground">Missing Alt</div>
            <div className="mt-0.5 font-mono font-semibold">
              {metrics.imagesMissingAlt !== null ? metrics.imagesMissingAlt : '—'}
            </div>
          </div>
          <div className="rounded-md border border-border bg-background/60 p-2.5">
            <div className="text-muted-foreground">OG Tags</div>
            <div className="mt-0.5 font-mono font-semibold">
              {metrics.openGraphTagsCount !== null ? metrics.openGraphTagsCount : '—'}
            </div>
          </div>
          <div className="rounded-md border border-border bg-background/60 p-2.5">
            <div className="text-muted-foreground">JSON-LD</div>
            <div className="mt-0.5 font-mono font-semibold">
              {metrics.structuredDataCount !== null
                ? metrics.structuredDataInvalidCount
                  ? `${metrics.structuredDataCount} (${metrics.structuredDataInvalidCount} invalid)`
                  : metrics.structuredDataCount
                : '—'}
            </div>
          </div>
        </div>
      )}

      {audit.status === 'completed' && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              SEO Findings
            </div>
            {totalFindings > findings.length && (
              <span className="text-[11px] text-muted-foreground font-mono">
                Showing {findings.length} of {totalFindings}
              </span>
            )}
          </div>
          {findingsQuery.isPending && (
            <LoadingState
              title="Loading SEO findings..."
              description="Fetching SEO evidence from the API."
              className="p-4"
            />
          )}
          {findingsQuery.isError && (
            <ErrorState
              title="Unable to load SEO findings"
              description="Could not retrieve SEO findings for this audit."
              onRetry={() => void findingsQuery.refetch()}
              className="p-4"
            />
          )}
          {!findingsQuery.isPending && !findingsQuery.isError && findings.length === 0 && (
            <EmptyState
              title={hasMeasuredMetric ? 'No SEO issues detected' : 'No SEO metrics captured'}
              description={
                hasMeasuredMetric
                  ? 'All analyzed SEO checks met their recommended guidelines.'
                  : 'Rendered HTML was not available for SEO analysis on this scan.'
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
