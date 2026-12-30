import { describe, expect, it } from 'vitest';
import {
  API_PREFIX,
  AUDIT_CATEGORIES,
  AUDIT_STATUSES,
  BRAND,
  FINDING_SEVERITIES,
  USER_ROLES,
} from '../src/index.js';

describe('@sitesage/shared constants', () => {
  it('defines the SiteSage brand identity and color tokens', () => {
    expect(BRAND.name).toBe('SiteSage');
    expect(BRAND.tagline).toBe('See deeper. Build better.');
    expect(BRAND.colors).toEqual({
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
    });
  });

  it('exposes the versioned API prefix and core domain enums', () => {
    expect(API_PREFIX).toBe('/api/v1');
    expect(USER_ROLES).toEqual(['USER', 'ADMIN']);
    expect(AUDIT_CATEGORIES).toEqual([
      'performance',
      'seo',
      'accessibility',
      'responsive',
      'technical',
    ]);
    expect(AUDIT_STATUSES).toEqual(['queued', 'running', 'completed', 'failed']);
    expect(FINDING_SEVERITIES).toEqual(['critical', 'high', 'medium', 'low', 'info']);
  });
});
