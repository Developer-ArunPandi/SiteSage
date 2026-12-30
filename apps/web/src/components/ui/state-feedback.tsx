import { AlertTriangle, CheckCircle2, FolderOpen, Loader2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Button } from './button';
import { Skeleton } from './skeleton';

interface StateFeedbackProps {
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
}

export function LoadingState({
  title = 'Loading...',
  description = 'Please wait while we fetch the requested data.',
  className,
}: Partial<Omit<StateFeedbackProps, 'action'>>) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'flex flex-col items-center justify-center rounded-lg border border-border bg-surface p-8 text-center',
        className,
      )}
    >
      <Loader2
        className="mb-3 h-7 w-7 animate-spin text-primary dark:text-accent"
        aria-hidden="true"
      />
      <p className="text-sm font-semibold text-foreground">{title}</p>
      <p className="mt-1 max-w-sm text-xs text-muted-foreground">{description}</p>
      <div className="mt-5 w-full max-w-md space-y-2.5">
        <Skeleton className="h-3.5 w-3/4 mx-auto" />
        <Skeleton className="h-3.5 w-full" />
        <Skeleton className="h-3.5 w-5/6 mx-auto" />
      </div>
    </div>
  );
}

export function EmptyState({ title, description, action, className }: StateFeedbackProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-surface/60 p-8 text-center',
        className,
      )}
    >
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full border border-border bg-background">
        <FolderOpen className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
      </div>
      <h4 className="text-sm font-semibold text-foreground">{title}</h4>
      <p className="mt-1 max-w-sm text-xs text-muted-foreground leading-relaxed">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({
  title,
  description,
  onRetry,
  className,
}: Omit<StateFeedbackProps, 'action'> & { onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col items-center justify-center rounded-lg border border-danger/40 bg-danger/10 p-8 text-center',
        className,
      )}
    >
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full border border-danger/30 bg-danger/15">
        <AlertTriangle className="h-5 w-5 text-danger" aria-hidden="true" />
      </div>
      <h4 className="text-sm font-semibold text-foreground">{title}</h4>
      <p className="mt-1 max-w-sm text-xs text-muted-foreground leading-relaxed">{description}</p>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry} className="mt-4">
          Try again
        </Button>
      )}
    </div>
  );
}

export function SuccessState({ title, description, action, className }: StateFeedbackProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'flex flex-col items-center justify-center rounded-lg border border-success/40 bg-success/10 p-8 text-center',
        className,
      )}
    >
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full border border-success/30 bg-success/15">
        <CheckCircle2 className="h-5 w-5 text-success" aria-hidden="true" />
      </div>
      <h4 className="text-sm font-semibold text-foreground">{title}</h4>
      <p className="mt-1 max-w-sm text-xs text-muted-foreground leading-relaxed">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
