import { describe, expect, it } from 'vitest';
import {
  API_PREFIX,
  AUDIT_CATEGORIES,
  AUDIT_STATUSES,
  BRAND,
  FINDING_SEVERITIES,
  USER_ROLES,
  validateAndNormalizeTargetUrl,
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

describe('validateAndNormalizeTargetUrl', () => {
  it('normalizes valid public URLs by lowercasing host, stripping default port and fragment', () => {
    const result = validateAndNormalizeTargetUrl('  HTTPS://Example.COM:443/docs?a=1#section  ');
    expect(result.valid).toBe(true);
    expect(result.normalized).toEqual({
      targetUrl: 'HTTPS://Example.COM:443/docs?a=1#section',
      normalizedUrl: 'https://example.com/docs?a=1',
      hostname: 'example.com',
    });
  });

  it('blocks localhost, loopback, private networks, IPv4-mapped IPv6, and cloud metadata literals', () => {
    const blocked = [
      'http://localhost:3000',
      'http://localhost./',
      'https://sub.localhost',
      'http://127.0.0.1/admin',
      'http://2130706433/',
      'http://0x7f000001/',
      'http://0177.0.0.1/',
      'http://169.254.169.254/latest/meta-data/',
      'http://10.0.0.5',
      'http://172.16.0.1',
      'http://192.168.1.10',
      'http://0.0.0.0:8080',
      'http://[::1]:3000',
      'http://[::ffff:127.0.0.1]/',
      'http://[::ffff:169.254.169.254]/',
      'http://[::ffff:7f00:1]/',
      'http://[fc00::1]/',
      'http://[fd12:3456::1]/',
      'http://[fe80::1]/',
    ];
    for (const url of blocked) {
      expect(validateAndNormalizeTargetUrl(url).valid, url).toBe(false);
    }
  });

  it('allows legitimate public domains starting with fc, fd, or fe80', () => {
    for (const url of ['https://fdic.gov', 'https://fcp.example.com', 'https://fe80.example.com']) {
      expect(validateAndNormalizeTargetUrl(url).valid, url).toBe(true);
    }
  });
});
