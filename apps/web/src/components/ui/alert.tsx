import type { VariantProps } from 'class-variance-authority';
import { AlertCircle, CheckCircle2, Info, TriangleAlert } from 'lucide-react';
import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';
import { alertVariants } from './variants';

export interface AlertProps
  extends HTMLAttributes<HTMLDivElement>, VariantProps<typeof alertVariants> {}

const iconMap = {
  default: Info,
  info: Info,
  success: CheckCircle2,
  warning: TriangleAlert,
  danger: AlertCircle,
} as const;

const iconColorMap = {
  default: 'text-muted-foreground',
  info: 'text-primary dark:text-accent',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
} as const;

export function Alert({ className, variant = 'default', children, ...props }: AlertProps) {
  const key = variant ?? 'default';
  const Icon = iconMap[key];
  const role = key === 'danger' || key === 'warning' ? 'alert' : 'status';

  return (
    <div role={role} className={cn(alertVariants({ variant }), className)} {...props}>
      <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', iconColorMap[key])} aria-hidden="true" />
      <div className="flex-1 space-y-1">{children}</div>
    </div>
  );
}

export function AlertTitle({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return <h5 className={cn('font-semibold leading-none tracking-tight', className)} {...props} />;
}

export function AlertDescription({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('text-sm text-muted-foreground', className)} {...props} />;
}
