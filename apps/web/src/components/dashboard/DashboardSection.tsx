import {
  AUDIT_STATUSES,
  createAuditSchema,
  type AuditDto,
  type AuditStatus,
} from '@sitesage/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  CheckCircle2,
  Clock,
  ExternalLink,
  Globe,
  LayoutDashboard,
  Play,
  Plus,
  Search,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  ErrorState,
  Input,
  Label,
  LoadingState,
  Separator,
} from '@/components/ui';
import { ApiClientError } from '@/lib/api-client';
import {
  createAudit,
  deleteAudit,
  fetchAudits,
  fetchAuditStats,
  triggerAuditScan,
} from '@/lib/audits-api';
import { fetchCurrentUser } from '@/lib/auth-api';
import { AccessibilityDetailsPanel } from '@/components/dashboard/AccessibilityDetailsPanel';
import { PerformanceDetailsPanel } from '@/components/dashboard/PerformanceDetailsPanel';
import { ResponsiveDetailsPanel } from '@/components/dashboard/ResponsiveDetailsPanel';
import { SeoDetailsPanel } from '@/components/dashboard/SeoDetailsPanel';
import { useDashboardStore, type AuditStatusFilter } from '@/stores/dashboard-store';

const CURRENT_USER_KEY = ['auth', 'me'] as const;
const AUDITS_KEY = ['audits'] as const;
const AUDIT_STATS_KEY = ['audits', 'stats'] as const;
const PAGE_SIZE = 10;

const statusBadgeVariant: Record<AuditStatus, 'outline' | 'default' | 'success' | 'danger'> = {
  queued: 'outline',
  running: 'default',
  completed: 'success',
  failed: 'danger',
};

function getFriendlyError(error: unknown): string {
  if (error instanceof ApiClientError) return error.message;
  if (error instanceof Error) return error.message;
  return 'An unexpected error occurred.';
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function DashboardSection() {
  const queryClient = useQueryClient();
  const { search, statusFilter, page, setSearch, setStatusFilter, setPage, resetFilters } =
    useDashboardStore();

  const [urlInput, setUrlInput] = useState('');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [scanActionError, setScanActionError] = useState<string | null>(null);
  const [scanningAuditId, setScanningAuditId] = useState<string | null>(null);
  const [inspectAuditSnapshot, setInspectAuditSnapshot] = useState<AuditDto | null>(null);
  const [confirmDeleteAudit, setConfirmDeleteAudit] = useState<AuditDto | null>(null);

  const sessionQuery = useQuery({
    queryKey: CURRENT_USER_KEY,
    queryFn: fetchCurrentUser,
    retry: false,
  });

  const currentUser = sessionQuery.data?.user ?? null;

  const statsQuery = useQuery({
    queryKey: AUDIT_STATS_KEY,
    queryFn: fetchAuditStats,
    enabled: Boolean(currentUser),
    retry: false,
    refetchInterval: (query) => (query.state.data && query.state.data.running > 0 ? 3000 : false),
  });

  const auditsQuery = useQuery({
    queryKey: [...AUDITS_KEY, { page, statusFilter, search }],
    queryFn: () =>
      fetchAudits({
        page,
        limit: PAGE_SIZE,
        status: statusFilter === 'all' ? undefined : statusFilter,
        search,
      }),
    enabled: Boolean(currentUser),
    retry: false,
    refetchInterval: (query) =>
      query.state.data?.items.some((item) => item.status === 'running') ? 3000 : false,
  });

  const submitMutation = useMutation({
    mutationFn: (url: string) => createAudit(url),
    onSuccess: (data) => {
      setSubmitError(null);
      setSubmitSuccess(`Queued audit for ${data.audit.hostname}.`);
      setUrlInput('');
      setPage(1);
      void queryClient.invalidateQueries({ queryKey: AUDITS_KEY });
      void queryClient.invalidateQueries({ queryKey: AUDIT_STATS_KEY });
    },
    onError: (err) => {
      setSubmitSuccess(null);
      setSubmitError(getFriendlyError(err));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (auditId: string) => deleteAudit(auditId),
    onSuccess: () => {
      setDeleteError(null);
      setConfirmDeleteAudit(null);
      if (audits.length === 1 && page > 1) {
        setPage(page - 1);
      }
      void queryClient.invalidateQueries({ queryKey: AUDITS_KEY });
      void queryClient.invalidateQueries({ queryKey: AUDIT_STATS_KEY });
    },
    onError: (err) => {
      setDeleteError(getFriendlyError(err));
    },
  });

  const scanMutation = useMutation({
    mutationFn: (auditId: string) => triggerAuditScan(auditId),
    onMutate: (auditId) => {
      setScanActionError(null);
      setScanningAuditId(auditId);
    },
    onSuccess: (data) => {
      setSubmitSuccess(`Scan started for ${data.audit.hostname}.`);
      void queryClient.invalidateQueries({ queryKey: AUDITS_KEY });
      void queryClient.invalidateQueries({ queryKey: AUDIT_STATS_KEY });
    },
    onError: (err) => {
      setScanActionError(getFriendlyError(err));
    },
    onSettled: () => {
      setScanningAuditId(null);
    },
  });

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);
    setSubmitSuccess(null);

    const parsed = createAuditSchema.safeParse({ url: urlInput });
    if (!parsed.success) {
      setSubmitError(parsed.error.issues[0]?.message ?? 'Enter a valid website URL.');
      return;
    }

    submitMutation.mutate(parsed.data.url);
  };

  const stats = statsQuery.data;
  const audits = auditsQuery.data?.items ?? [];
  const pagination = auditsQuery.data?.pagination;
  const inspectAudit = inspectAuditSnapshot
    ? (audits.find((item) => item.id === inspectAuditSnapshot.id) ?? inspectAuditSnapshot)
    : null;
  const isUnauthenticatedError =
    sessionQuery.error instanceof ApiClientError && sessionQuery.error.status === 401;

  return (
    <section id="dashboard" className="scroll-mt-24 space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5">
          <LayoutDashboard className="h-5 w-5 text-primary dark:text-accent" aria-hidden="true" />
          <h2 className="text-xl font-semibold tracking-tight">Audit Dashboard</h2>
        </div>
        <Badge variant="outline" className="w-fit font-mono text-[11px]">
          Phase 9 · Multi-Viewport Audits
        </Badge>
      </div>

      {sessionQuery.isPending && (
        <LoadingState
          title="Loading workspace..."
          description="Checking your authenticated session."
        />
      )}

      {sessionQuery.isError && !isUnauthenticatedError && (
        <ErrorState
          title="Dashboard service unavailable"
          description={getFriendlyError(sessionQuery.error)}
          onRetry={() => void sessionQuery.refetch()}
        />
      )}

      {!sessionQuery.isPending &&
        !currentUser &&
        (!sessionQuery.isError || isUnauthenticatedError) && (
          <Card>
            <CardHeader>
              <CardTitle>Sign in to submit websites</CardTitle>
              <CardDescription>
                Audit submissions and history are strictly scoped to your authenticated account.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild>
                <a href="#auth">Go to Account Access</a>
              </Button>
            </CardContent>
          </Card>
        )}

      {!sessionQuery.isPending && currentUser && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-primary dark:text-accent" aria-hidden="true" />
                Submit Website URL
              </CardTitle>
              <CardDescription>
                Queue a public <code className="text-xs">http://</code> or{' '}
                <code className="text-xs">https://</code> URL for isolated Playwright scanning,
                performance, SEO, accessibility, and responsive multi-viewport inspection.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form
                onSubmit={handleSubmit}
                className="flex flex-col gap-3 sm:flex-row sm:items-end"
                noValidate
              >
                <div className="flex-1 space-y-2">
                  <Label htmlFor="audit-url-input">Website URL</Label>
                  <Input
                    id="audit-url-input"
                    type="url"
                    mono
                    placeholder="https://example.com"
                    value={urlInput}
                    onChange={(e) => {
                      setUrlInput(e.target.value);
                      if (submitError) setSubmitError(null);
                      if (submitSuccess) setSubmitSuccess(null);
                    }}
                    aria-invalid={Boolean(submitError)}
                    aria-describedby={submitError ? 'audit-submit-error' : undefined}
                  />
                </div>
                <Button
                  type="submit"
                  className="sm:h-10 shrink-0"
                  isLoading={submitMutation.isPending}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Submit URL
                </Button>
              </form>

              {submitError && (
                <Alert id="audit-submit-error" variant="danger">
                  <AlertTitle>Submission rejected</AlertTitle>
                  <AlertDescription>{submitError}</AlertDescription>
                </Alert>
              )}

              {submitSuccess && (
                <Alert variant="success">
                  <AlertTitle>Audit queued</AlertTitle>
                  <AlertDescription>{submitSuccess}</AlertDescription>
                </Alert>
              )}
            </CardContent>
          </Card>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Card>
              <CardContent className="p-4 space-y-1">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Total Audits</span>
                  <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                </div>
                <p className="text-2xl font-bold font-mono">{stats ? stats.totalAudits : '—'}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4 space-y-1">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Queued</span>
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                </div>
                <p className="text-2xl font-bold font-mono">{stats ? stats.queued : '—'}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4 space-y-1">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Completed</span>
                  <CheckCircle2 className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                </div>
                <p className="text-2xl font-bold font-mono">{stats ? stats.completed : '—'}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4 space-y-1">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Failed</span>
                  <XCircle className="h-3.5 w-3.5 text-danger" aria-hidden="true" />
                </div>
                <p className="text-2xl font-bold font-mono">{stats ? stats.failed : '—'}</p>
              </CardContent>
            </Card>
            <Card className="col-span-2 lg:col-span-1">
              <CardContent className="p-4 space-y-1">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Avg. Score</span>
                </div>
                <p className="text-2xl font-bold font-mono">
                  {stats && stats.averageOverallScore !== null ? stats.averageOverallScore : '—'}
                </p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle>Submitted Audits</CardTitle>
                  <CardDescription>
                    Owned by <span className="font-mono text-xs">{currentUser.email}</span>.
                  </CardDescription>
                </div>
                <Button variant="outline" size="sm" onClick={() => void auditsQuery.refetch()}>
                  Refresh
                </Button>
              </div>

              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="relative w-full lg:max-w-xs">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    type="search"
                    aria-label="Filter audits by hostname or URL"
                    placeholder="Search hostname or URL..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="pl-9"
                  />
                </div>

                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by status">
                  {(['all', ...AUDIT_STATUSES] as AuditStatusFilter[]).map((item) => (
                    <Button
                      key={item}
                      size="sm"
                      variant={statusFilter === item ? 'default' : 'outline'}
                      aria-pressed={statusFilter === item}
                      onClick={() => setStatusFilter(item)}
                      className="capitalize"
                    >
                      {item}
                    </Button>
                  ))}
                </div>
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              {scanActionError && (
                <Alert variant="danger">
                  <AlertTitle>Scan could not start</AlertTitle>
                  <AlertDescription>{scanActionError}</AlertDescription>
                </Alert>
              )}

              {auditsQuery.isPending && (
                <LoadingState
                  title="Loading audit history..."
                  description="Fetching your submitted audits from MongoDB."
                />
              )}

              {auditsQuery.isError && (
                <ErrorState
                  title="Unable to load audits"
                  description={getFriendlyError(auditsQuery.error)}
                  onRetry={() => void auditsQuery.refetch()}
                />
              )}

              {!auditsQuery.isPending && !auditsQuery.isError && audits.length === 0 && (
                <EmptyState
                  title={
                    search || statusFilter !== 'all'
                      ? 'No matching audits'
                      : 'No audits submitted yet'
                  }
                  description={
                    search || statusFilter !== 'all'
                      ? 'Try clearing your search or status filter.'
                      : 'Submit a public website URL above to queue your first SiteSage audit.'
                  }
                  action={
                    search || statusFilter !== 'all' ? (
                      <Button size="sm" variant="outline" onClick={resetFilters}>
                        Clear filters
                      </Button>
                    ) : undefined
                  }
                />
              )}

              {!auditsQuery.isPending && !auditsQuery.isError && audits.length > 0 && (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-border text-xs uppercase tracking-wider text-muted-foreground">
                        <tr>
                          <th className="py-2 pr-4">Target</th>
                          <th className="py-2 pr-4">Status</th>
                          <th className="py-2 pr-4">Score</th>
                          <th className="py-2 pr-4">Submitted</th>
                          <th className="py-2 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {audits.map((audit) => (
                          <tr key={audit.id}>
                            <td className="py-3 pr-4">
                              <div className="font-medium text-foreground">{audit.hostname}</div>
                              <div className="font-mono text-xs text-muted-foreground truncate max-w-xs sm:max-w-md">
                                {audit.normalizedUrl}
                              </div>
                            </td>
                            <td className="py-3 pr-4">
                              <Badge
                                variant={statusBadgeVariant[audit.status]}
                                className="font-mono uppercase tracking-wider"
                              >
                                {audit.status}
                              </Badge>
                            </td>
                            <td className="py-3 pr-4 font-mono text-muted-foreground">
                              {audit.scores.overall !== null ? audit.scores.overall : '—'}
                            </td>
                            <td className="py-3 pr-4 text-xs text-muted-foreground whitespace-nowrap">
                              {formatDate(audit.createdAt)}
                            </td>
                            <td className="py-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {(audit.status === 'queued' || audit.status === 'failed') && (
                                  <Button
                                    size="sm"
                                    variant="default"
                                    isLoading={scanningAuditId === audit.id}
                                    onClick={() => scanMutation.mutate(audit.id)}
                                  >
                                    {scanningAuditId !== audit.id && (
                                      <Play className="h-3.5 w-3.5" aria-hidden="true" />
                                    )}
                                    {audit.status === 'failed' ? 'Retry scan' : 'Run scan'}
                                  </Button>
                                )}
                                {audit.status === 'running' && (
                                  <Button size="sm" variant="outline" isLoading>
                                    Scanning
                                  </Button>
                                )}
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setInspectAuditSnapshot(audit)}
                                >
                                  Details
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  aria-label={`Delete audit for ${audit.hostname}`}
                                  onClick={() => {
                                    setDeleteError(null);
                                    setConfirmDeleteAudit(audit);
                                  }}
                                >
                                  <Trash2 className="h-4 w-4 text-danger" aria-hidden="true" />
                                </Button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {pagination && pagination.totalPages > 1 && (
                    <div className="flex items-center justify-between border-t border-border pt-4 text-xs text-muted-foreground">
                      <span>
                        Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
                      </span>
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={pagination.page <= 1}
                          onClick={() => setPage(pagination.page - 1)}
                        >
                          Previous
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={pagination.page >= pagination.totalPages}
                          onClick={() => setPage(pagination.page + 1)}
                        >
                          Next
                        </Button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      <Dialog
        open={Boolean(inspectAudit)}
        onOpenChange={(open) => !open && setInspectAuditSnapshot(null)}
      >
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{inspectAudit?.hostname}</DialogTitle>
            <DialogDescription className="font-mono text-xs break-all">
              {inspectAudit?.normalizedUrl}
            </DialogDescription>
          </DialogHeader>
          {inspectAudit && (
            <div className="space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Status</span>
                <Badge
                  variant={statusBadgeVariant[inspectAudit.status]}
                  className="font-mono uppercase"
                >
                  {inspectAudit.status}
                </Badge>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Audit ID</span>
                <code className="text-xs">{inspectAudit.id}</code>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Overall Score</span>
                <span className="font-mono">
                  {inspectAudit.scores.overall !== null
                    ? inspectAudit.scores.overall
                    : 'Pending scan'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Submitted</span>
                <span className="text-xs">{formatDate(inspectAudit.createdAt)}</span>
              </div>
              {inspectAudit.scanMeta.httpStatus !== null && (
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">HTTP Status</span>
                  <code className="text-xs">{inspectAudit.scanMeta.httpStatus}</code>
                </div>
              )}
              {inspectAudit.scanMeta.loadTimeMs !== null && (
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Load Time</span>
                  <code className="text-xs">{inspectAudit.scanMeta.loadTimeMs} ms</code>
                </div>
              )}
              {inspectAudit.scanMeta.pageTitle && (
                <div className="flex items-start justify-between gap-4">
                  <span className="text-muted-foreground shrink-0">Page Title</span>
                  <span className="text-xs text-right break-words">
                    {inspectAudit.scanMeta.pageTitle}
                  </span>
                </div>
              )}
              {inspectAudit.scanMeta.finalUrl && (
                <div className="flex items-start justify-between gap-4">
                  <span className="text-muted-foreground shrink-0">Final URL</span>
                  <code className="text-[11px] text-right break-all">
                    {inspectAudit.scanMeta.finalUrl}
                  </code>
                </div>
              )}
              {inspectAudit.scanMeta.redirectCount > 0 && (
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Redirects</span>
                  <code className="text-xs">{inspectAudit.scanMeta.redirectCount}</code>
                </div>
              )}
              {inspectAudit.scanMeta.viewportsTested.length > 0 && (
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Viewports</span>
                  <code className="text-xs">
                    {inspectAudit.scanMeta.viewportsTested.join(', ')}
                  </code>
                </div>
              )}
              {inspectAudit.errorMessage && (
                <Alert variant="danger">
                  <AlertTitle>Failure reason</AlertTitle>
                  <AlertDescription>{inspectAudit.errorMessage}</AlertDescription>
                </Alert>
              )}
              <PerformanceDetailsPanel audit={inspectAudit} />
              <SeoDetailsPanel audit={inspectAudit} />
              <AccessibilityDetailsPanel audit={inspectAudit} />
              <ResponsiveDetailsPanel audit={inspectAudit} />
            </div>
          )}
          <DialogFooter>
            {inspectAudit && (
              <Button variant="outline" asChild>
                <a href={inspectAudit.normalizedUrl} target="_blank" rel="noopener noreferrer">
                  Open URL
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </Button>
            )}
            <DialogClose asChild>
              <Button>Close</Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(confirmDeleteAudit)}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteError(null);
            setConfirmDeleteAudit(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete audit?</DialogTitle>
            <DialogDescription>
              This permanently removes the audit record for{' '}
              <strong className="text-foreground">{confirmDeleteAudit?.hostname}</strong> and any
              associated findings.
            </DialogDescription>
          </DialogHeader>
          {deleteError && (
            <Alert variant="danger">
              <AlertTitle>Unable to delete audit</AlertTitle>
              <AlertDescription>{deleteError}</AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">Cancel</Button>
            </DialogClose>
            <Button
              variant="destructive"
              isLoading={deleteMutation.isPending}
              onClick={() => confirmDeleteAudit && deleteMutation.mutate(confirmDeleteAudit.id)}
            >
              Delete audit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Separator className="mt-10" />
    </section>
  );
}
