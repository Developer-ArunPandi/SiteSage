import { describe, expect, it, vi } from 'vitest';
import { countRedirectHops } from '../src/modules/scanner/browser-worker.js';
import {
  isAllowedProtocol,
  isBlockedIpAddress,
  SsrfBlockedError,
  validateAndResolveUrl,
} from '../src/modules/scanner/ssrf-guard.js';

describe('SSRF guard — IP range classification', () => {
  it('blocks private, loopback, link-local, metadata, CGNAT, documentation, multicast, and reserved IPv4', () => {
    const blocked = [
      '0.0.0.0',
      '0.1.2.3',
      '10.0.0.1',
      '10.255.255.254',
      '100.64.0.1',
      '100.127.255.255',
      '127.0.0.1',
      '127.255.255.254',
      '169.254.169.254',
      '172.16.0.1',
      '172.31.255.255',
      '192.0.0.1',
      '192.0.2.1',
      '192.168.0.1',
      '198.18.0.1',
      '198.51.100.1',
      '203.0.113.1',
      '224.0.0.1',
      '240.0.0.1',
      '255.255.255.255',
    ];
    for (const ip of blocked) {
      expect(isBlockedIpAddress(ip), ip).toBe(true);
    }
  });

  it('allows public IPv4 addresses', () => {
    for (const ip of ['1.1.1.1', '8.8.8.8', '93.184.216.34', '172.15.255.255', '172.32.0.1']) {
      expect(isBlockedIpAddress(ip), ip).toBe(false);
    }
  });

  it('blocks loopback, unique-local, link-local, site-local, multicast, tunneling, IPv4-compatible, and mapped-private IPv6', () => {
    const blocked = [
      '::',
      '::1',
      '::127.0.0.1',
      '::169.254.169.254',
      'fc00::1',
      'fd12:3456::1',
      'fe80::1',
      'fec0::1',
      'ff02::1',
      '2001:0000:4136:e378:8000:63bf:3fff:fdd2',
      '2001:db8::1',
      '64:ff9b::1',
      '2002:c0a8:0101::',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      '::ffff:169.254.169.254',
      '::ffff:a9fe:a9fe',
    ];
    for (const ip of blocked) {
      expect(isBlockedIpAddress(ip), ip).toBe(true);
    }
  });

  it('counts redirect hops synchronously via redirectedFrom chain', () => {
    interface FakeReq {
      redirectedFrom: () => FakeReq | null;
    }
    const r0: FakeReq = { redirectedFrom: () => null };
    const r1: FakeReq = { redirectedFrom: () => r0 };
    const r2: FakeReq = { redirectedFrom: () => r1 };
    const r3: FakeReq = { redirectedFrom: () => r2 };

    expect(countRedirectHops(r0)).toBe(0);
    expect(countRedirectHops(r1)).toBe(1);
    expect(countRedirectHops(r3)).toBe(3);
  });

  it('allows public IPv6 and mapped-public IPv6 addresses', () => {
    expect(isBlockedIpAddress('2606:2800:220:1:248:1893:25c8:1946')).toBe(false);
    expect(isBlockedIpAddress('::ffff:93.184.216.34')).toBe(false);
  });

  it('validates allowed protocols strictly', () => {
    expect(isAllowedProtocol('https://example.com')).toBe(true);
    expect(isAllowedProtocol('http://example.com')).toBe(true);
    expect(isAllowedProtocol('file:///etc/passwd')).toBe(false);
    expect(isAllowedProtocol('ftp://example.com')).toBe(false);
    expect(isAllowedProtocol('ws://example.com')).toBe(false);
    expect(isAllowedProtocol('data:text/html,<script>')).toBe(false);
    expect(isAllowedProtocol('javascript:alert(1)')).toBe(false);
  });
});

describe('SSRF guard — DNS resolution & caching', () => {
  it('blocks cloud metadata and .internal hostnames before DNS lookup', async () => {
    const dnsLookup = vi.fn();
    await expect(
      validateAndResolveUrl('http://metadata.google.internal/computeMetadata/v1/', { dnsLookup }),
    ).rejects.toBeInstanceOf(SsrfBlockedError);
    await expect(
      validateAndResolveUrl('http://service.internal/', { dnsLookup }),
    ).rejects.toBeInstanceOf(SsrfBlockedError);
    expect(dnsLookup).not.toHaveBeenCalled();
  });

  it('fails closed if ANY DNS record resolves to a private IP (dual-homed bypass)', async () => {
    const dnsLookup = vi.fn().mockResolvedValue([
      { address: '93.184.216.34', family: 4 },
      { address: '10.0.0.5', family: 4 },
    ]);

    await expect(
      validateAndResolveUrl('https://dual.example.com', { dnsLookup }),
    ).rejects.toBeInstanceOf(SsrfBlockedError);
  });

  it('fails closed on empty DNS results or lookup errors', async () => {
    await expect(
      validateAndResolveUrl('https://empty.example.com', {
        dnsLookup: async () => [],
      }),
    ).rejects.toBeInstanceOf(SsrfBlockedError);

    await expect(
      validateAndResolveUrl('https://nx.example.com', {
        dnsLookup: async () => {
          throw new Error('ENOTFOUND');
        },
      }),
    ).rejects.toBeInstanceOf(SsrfBlockedError);
  });

  it('resolves and caches safe public hostnames', async () => {
    const dnsLookup = vi.fn().mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
    const dnsCache = new Map();

    const first = await validateAndResolveUrl('https://example.com', { dnsLookup, dnsCache });
    const second = await validateAndResolveUrl('https://example.com/about', {
      dnsLookup,
      dnsCache,
    });

    expect(first.addresses[0]?.address).toBe('93.184.216.34');
    expect(second.url).toBe('https://example.com/about');
    expect(dnsLookup).toHaveBeenCalledTimes(1);
  });
});
