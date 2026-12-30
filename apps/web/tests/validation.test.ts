import { describe, expect, it } from 'vitest';
import { MAX_URL_LENGTH, validatePublicUrlSyntax } from '@/lib/validation';

describe('validatePublicUrlSyntax', () => {
  it('rejects empty input', () => {
    expect(validatePublicUrlSyntax('   ').valid).toBe(false);
  });

  it('rejects URLs exceeding MAX_URL_LENGTH', () => {
    const tooLong = `https://example.com/${'a'.repeat(MAX_URL_LENGTH)}`;
    expect(validatePublicUrlSyntax(tooLong).valid).toBe(false);
  });

  it('rejects malformed URLs', () => {
    expect(validatePublicUrlSyntax('not-a-url').valid).toBe(false);
    expect(validatePublicUrlSyntax('example.com').valid).toBe(false);
  });

  it('rejects non-http(s) protocols', () => {
    expect(validatePublicUrlSyntax('javascript:alert(1)').valid).toBe(false);
    expect(validatePublicUrlSyntax('file:///etc/passwd').valid).toBe(false);
    expect(validatePublicUrlSyntax('ftp://example.com').valid).toBe(false);
  });

  it('rejects URLs with embedded credentials or bare userinfo delimiter', () => {
    expect(validatePublicUrlSyntax('https://user:pass@example.com').valid).toBe(false);
    expect(validatePublicUrlSyntax('https://token@example.com').valid).toBe(false);
    expect(validatePublicUrlSyntax('https://@example.com').valid).toBe(false);
  });

  it('accepts valid http and https URLs', () => {
    expect(validatePublicUrlSyntax('https://example.com').valid).toBe(true);
    expect(validatePublicUrlSyntax('http://example.com/path?a=1').valid).toBe(true);
  });
});
