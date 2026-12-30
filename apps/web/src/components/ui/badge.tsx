import type { FindingSeverity } from '@sitesage/shared';
import type { VariantProps } from 'class-variance-authority';
import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';
import { badgeVariants } from './variants';

export interface BadgeProps
  extends HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

const severityConfig: Record<
  FindingSeverity,
  { label: string; variant: VariantProps<typeof badgeVariants>['variant'] }
> = {
  critical: { label: 'Critical', variant: 'critical' },
  high: { label: 'High', variant: 'danger' },
  medium: { label: 'Medium', variant: 'warning' },
  low: { label: 'Low', variant: 'default' },
  info: { label: 'Info', variant: 'outline' },
};

export function SeverityBadge({
  severity,
  className,
}: {
  severity: FindingSeverity;
  className?: string;
}) {
  const config = severityConfig[severity];
  return (
    <Badge variant={config.variant} className={cn('font-mono uppercase tracking-wider', className)}>
      {config.label}
    </Badge>
  );
}
