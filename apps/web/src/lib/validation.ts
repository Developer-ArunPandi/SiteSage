export const MAX_URL_LENGTH = 2048;

export interface UrlValidationResult {
  valid: boolean;
  message: string;
}

export function validatePublicUrlSyntax(raw: string): UrlValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, message: 'Enter a website URL to validate.' };
  }

  if (trimmed.length > MAX_URL_LENGTH) {
    return {
      valid: false,
      message: `URL must not exceed ${MAX_URL_LENGTH} characters.`,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      message: 'Enter a valid URL including protocol, e.g. https://example.com',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      valid: false,
      message: 'Only http:// and https:// protocols are permitted.',
    };
  }

  if (parsed.username || parsed.password || /^https?:\/\/[^/?#]*@/i.test(trimmed)) {
    return {
      valid: false,
      message: 'URLs containing embedded credentials are not allowed.',
    };
  }

  return {
    valid: true,
    message: 'Valid URL syntax. Full SSRF & DNS verification runs server-side starting Phase 5.',
  };
}
