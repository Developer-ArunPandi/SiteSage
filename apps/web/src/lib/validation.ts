import {
  MAX_URL_LENGTH,
  validateAndNormalizeTargetUrl,
  type UrlCheckResult,
} from '@sitesage/shared';

export { MAX_URL_LENGTH };

export type UrlValidationResult = UrlCheckResult;

export function validatePublicUrlSyntax(raw: string): UrlValidationResult {
  return validateAndNormalizeTargetUrl(raw);
}
