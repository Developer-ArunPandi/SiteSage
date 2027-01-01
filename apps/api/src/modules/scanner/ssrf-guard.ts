import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { validateAndNormalizeTargetUrl } from '@sitesage/shared';

export interface DnsAddress {
  address: string;
  family: number;
}

export type DnsLookupFn = (hostname: string) => Promise<DnsAddress[]>;

export class SsrfBlockedError extends Error {
  public readonly reason: string;

  constructor(reason: string) {
    super(reason);
    this.name = 'SsrfBlockedError';
    this.reason = reason;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

const BLOCKED_METADATA_HOSTS = new Set([
  'localhost',
  'metadata.google.internal',
  'metadata.goog',
  'metadata.azure.internal',
  'metadata.aws.internal',
  'kubernetes.default',
  'kubernetes.default.svc',
]);

function defaultDnsLookup(hostname: string): Promise<DnsAddress[]> {
  return lookup(hostname, { all: true, verbatim: true });
}

export function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts as [number, number, number, number];

  // 0.0.0.0/8 (this network)
  if (a === 0) return true;
  // 10.0.0.0/8 (RFC1918)
  if (a === 10) return true;
  // 100.64.0.0/10 (RFC6598 CGNAT)
  if (a === 100 && b >= 64 && b <= 127) return true;
  // 127.0.0.0/8 (loopback)
  if (a === 127) return true;
  // 169.254.0.0/16 (link-local & cloud metadata 169.254.169.254)
  if (a === 169 && b === 254) return true;
  // 172.16.0.0/12 (RFC1918)
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.0.0.0/24 (IETF protocol assignments)
  if (a === 192 && b === 0 && c === 0) return true;
  // 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 0 && c === 2) return true;
  // 192.168.0.0/16 (RFC1918)
  if (a === 192 && b === 168) return true;
  // 198.18.0.0/15 (benchmarking)
  if (a === 198 && (b === 18 || b === 19)) return true;
  // 198.51.100.0/24 (TEST-NET-2)
  if (a === 198 && b === 51 && c === 100) return true;
  // 203.0.113.0/24 (TEST-NET-3)
  if (a === 203 && b === 0 && c === 113) return true;
  // 224.0.0.0/4 (multicast) and 240.0.0.0/4 (reserved + broadcast)
  if (a >= 224) return true;

  return false;
}

function expandIpv6(address: string): number[] | null {
  const lower = address.toLowerCase();
  // Strip zone ID if present (e.g., fe80::1%eth0)
  const noZone = lower.split('%')[0] ?? lower;

  const doubleColonParts = noZone.split('::');
  if (doubleColonParts.length > 2) return null;

  const parseSegmentGroup = (group: string): number[] | null => {
    if (!group) return [];
    const tokens = group.split(':');
    const result: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (!token) return null;
      if (token.includes('.')) {
        if (i !== tokens.length - 1) return null;
        const octets = token.split('.').map(Number);
        if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
          return null;
        }
        const [a, b, c, d] = octets as [number, number, number, number];
        result.push((a << 8) | b, (c << 8) | d);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
        result.push(parseInt(token, 16));
      }
    }
    return result;
  };

  if (doubleColonParts.length === 1) {
    const groups = parseSegmentGroup(doubleColonParts[0] ?? '');
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parseSegmentGroup(doubleColonParts[0] ?? '');
  const right = parseSegmentGroup(doubleColonParts[1] ?? '');
  if (!left || !right || left.length + right.length >= 8) return null;
  const zeros = new Array<number>(8 - left.length - right.length).fill(0);
  return [...left, ...zeros, ...right];
}

export function isBlockedIpv6(ip: string): boolean {
  const groups = expandIpv6(ip);
  if (!groups) return true;

  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];

  // ::/96 (unspecified ::, loopback ::1, and deprecated IPv4-compatible ::a.b.c.d)
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
    return true;
  }

  // ::ffff:0:0/96 (IPv4-mapped IPv6)
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
    const a = (g6 >> 8) & 0xff;
    const b = g6 & 0xff;
    const c = (g7 >> 8) & 0xff;
    const d = g7 & 0xff;
    return isBlockedIpv4(`${a}.${b}.${c}.${d}`);
  }

  // 64:ff9b::/96 (NAT64 well-known prefix)
  if (g0 === 0x0064 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
    return true;
  }

  // 2001::/32 (Teredo tunneling)
  if (g0 === 0x2001 && g1 === 0x0000) return true;

  // 2002::/16 (6to4 tunneling)
  if (g0 === 0x2002) return true;

  // 2001:db8::/32 (documentation)
  if (g0 === 0x2001 && g1 === 0x0db8) return true;

  // fc00::/7 (unique local fc00..fdff)
  if ((g0 & 0xfe00) === 0xfc00) return true;

  // fe80::/10 (link-local fe80..febf)
  if ((g0 & 0xffc0) === 0xfe80) return true;

  // fec0::/10 (deprecated site-local fec0..feff)
  if ((g0 & 0xffc0) === 0xfec0) return true;

  // ff00::/8 (multicast)
  if ((g0 & 0xff00) === 0xff00) return true;

  return false;
}

export function isBlockedIpAddress(ip: string): boolean {
  const clean = ip.replace(/^\[|\]$/g, '');
  const version = isIP(clean);
  if (version === 4) return isBlockedIpv4(clean);
  if (version === 6) return isBlockedIpv6(clean);
  return true;
}

function isBlockedHostnameLiteral(hostname: string): boolean {
  const clean = hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.+$/, '');

  if (BLOCKED_METADATA_HOSTS.has(clean)) return true;
  if (clean.endsWith('.localhost') || clean.endsWith('.local') || clean.endsWith('.internal')) {
    return true;
  }
  return false;
}

export interface ValidateResolveOptions {
  dnsLookup?: DnsLookupFn;
  dnsCache?: Map<string, DnsAddress[]>;
}

export interface ResolvedSafeTarget {
  url: string;
  hostname: string;
  addresses: DnsAddress[];
}

export async function validateAndResolveUrl(
  rawUrl: string,
  options: ValidateResolveOptions = {},
): Promise<ResolvedSafeTarget> {
  const check = validateAndNormalizeTargetUrl(rawUrl);
  if (!check.valid || !check.normalized) {
    throw new SsrfBlockedError(check.message);
  }

  const parsed = new URL(check.normalized.normalizedUrl);
  const hostname = parsed.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.+$/, '');

  if (isBlockedHostnameLiteral(hostname)) {
    throw new SsrfBlockedError('Target destination is blocked by SSRF policy.');
  }

  const ipVersion = isIP(hostname);
  if (ipVersion !== 0) {
    if (isBlockedIpAddress(hostname)) {
      throw new SsrfBlockedError('Target IP address is blocked by SSRF policy.');
    }
    return {
      url: check.normalized.normalizedUrl,
      hostname,
      addresses: [{ address: hostname, family: ipVersion }],
    };
  }

  const dnsLookup = options.dnsLookup ?? defaultDnsLookup;
  const cached = options.dnsCache?.get(hostname);
  let addresses: DnsAddress[];

  if (cached) {
    addresses = cached;
  } else {
    try {
      addresses = await dnsLookup(hostname);
    } catch {
      throw new SsrfBlockedError(`Unable to resolve hostname "${hostname}".`);
    }
    if (!addresses || addresses.length === 0) {
      throw new SsrfBlockedError(`Hostname "${hostname}" resolved to no IP addresses.`);
    }
    options.dnsCache?.set(hostname, addresses);
  }

  // Fail closed if ANY resolved record points to a private/loopback/link-local/reserved IP.
  for (const record of addresses) {
    if (isBlockedIpAddress(record.address)) {
      throw new SsrfBlockedError('Hostname resolves to a blocked private or internal IP address.');
    }
  }

  return {
    url: check.normalized.normalizedUrl,
    hostname,
    addresses,
  };
}

export function isAllowedProtocol(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}
