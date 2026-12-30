import { cva } from 'class-variance-authority';

export const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 cursor-pointer',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground shadow-sm hover:bg-primary-hover',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
        outline: 'border border-border bg-transparent text-foreground hover:bg-muted',
        ghost: 'text-foreground hover:bg-muted hover:text-foreground',
        destructive: 'bg-red-600 text-white shadow-sm hover:bg-red-700',
        link: 'text-primary dark:text-accent underline-offset-4 hover:underline',
      },
      size: {
        sm: 'h-8 rounded-md px-3 text-xs',
        default: 'h-9 px-4 py-2',
        lg: 'h-11 rounded-md px-6 text-base',
        icon: 'h-9 w-9',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors',
  {
    variants: {
      variant: {
        default:
          'border-primary/30 bg-primary/10 text-violet-800 dark:bg-primary/15 dark:text-accent',
        secondary: 'border-border bg-secondary text-secondary-foreground',
        outline: 'border-border text-muted-foreground',
        success:
          'border-emerald-600/30 bg-emerald-600/10 text-emerald-800 dark:border-success/30 dark:bg-success/15 dark:text-success',
        warning:
          'border-amber-600/35 bg-amber-500/15 text-amber-900 dark:border-warning/30 dark:bg-warning/15 dark:text-warning',
        danger:
          'border-red-600/30 bg-red-600/10 text-red-800 dark:border-danger/35 dark:bg-danger/15 dark:text-red-300',
        critical:
          'border-red-700 bg-red-700 text-white shadow-xs dark:border-red-500 dark:bg-red-700',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export const alertVariants = cva(
  'relative flex w-full gap-3 rounded-lg border px-4 py-3 text-sm leading-relaxed',
  {
    variants: {
      variant: {
        default: 'border-border bg-surface text-foreground',
        info: 'border-primary/35 bg-primary/10 text-foreground',
        success: 'border-success/35 bg-success/10 text-foreground',
        warning: 'border-warning/35 bg-warning/10 text-foreground',
        danger: 'border-danger/35 bg-danger/10 text-foreground',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);
