import { cn } from '@/lib/utils';
import { BRAND } from '@sitesage/shared';

interface BrandLogoProps {
  showTagline?: boolean;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const sizeMap = {
  sm: { icon: 'h-7 w-7', logo: 'h-8 w-auto', text: 'text-base', tagline: 'text-[11px]' },
  md: { icon: 'h-9 w-9', logo: 'h-10 w-auto', text: 'text-lg', tagline: 'text-xs' },
  lg: { icon: 'h-12 w-12', logo: 'h-12 w-auto', text: 'text-2xl', tagline: 'text-sm' },
} as const;

export function BrandLogo({ showTagline = false, size = 'md', className }: BrandLogoProps) {
  const styles = sizeMap[size];

  if (!showTagline) {
    return (
      <span className={cn('inline-flex items-center select-none', className)}>
        <span className="sr-only">{BRAND.name}</span>
        <img
          src="/brand/sitesage-logo.svg"
          alt=""
          aria-hidden="true"
          width={420}
          height={120}
          className={cn(styles.logo, 'block dark:hidden shrink-0')}
        />
        <img
          src="/brand/sitesage-logo-dark.svg"
          alt=""
          aria-hidden="true"
          width={420}
          height={120}
          className={cn(styles.logo, 'hidden dark:block shrink-0')}
        />
      </span>
    );
  }

  return (
    <div className={cn('inline-flex items-center gap-2.5 select-none', className)}>
      <img
        src="/brand/sitesage-mark.svg"
        alt=""
        aria-hidden="true"
        width={128}
        height={128}
        className={cn(styles.icon, 'shrink-0')}
      />
      <div className="flex flex-col leading-none">
        <span className={cn('font-bold tracking-tight text-foreground', styles.text)}>
          Site<span className="text-primary dark:text-accent">Sage</span>
        </span>
        <span className={cn('mt-1 text-muted-foreground tracking-normal', styles.tagline)}>
          {BRAND.tagline}
        </span>
      </div>
    </div>
  );
}
