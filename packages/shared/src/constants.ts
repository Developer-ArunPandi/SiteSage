export const BRAND = {
  name: 'SiteSage',
  tagline: 'See deeper. Build better.',
  colors: {
    primary: '#7657F6',
    accent: '#A78BFA',
    background: '#101827',
    surface: '#182235',
    lightBackground: '#F8FAFC',
    text: '#F8FAFC',
    muted: '#94A3B8',
    success: '#22C55E',
    warning: '#F59E0B',
    danger: '#EF4444',
  },
} as const;

export const API_PREFIX = '/api/v1' as const;

export const USER_ROLES = ['USER', 'ADMIN'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const AUDIT_CATEGORIES = [
  'performance',
  'seo',
  'accessibility',
  'responsive',
  'technical',
] as const;
export type AuditCategory = (typeof AUDIT_CATEGORIES)[number];

export const AUDIT_STATUSES = ['queued', 'running', 'completed', 'failed'] as const;
export type AuditStatus = (typeof AUDIT_STATUSES)[number];

export const FINDING_SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'] as const;
export type FindingSeverity = (typeof FINDING_SEVERITIES)[number];
