import type { CookieOptions, Response } from 'express';
import type { AppEnv } from '../../config/env.js';

export const ACCESS_COOKIE_NAME = 'ss_access';
export const REFRESH_COOKIE_NAME = 'ss_refresh';

export function buildCookieOptions(
  env: Pick<AppEnv, 'COOKIE_SECURE' | 'API_PREFIX'>,
  kind: 'access' | 'refresh',
  maxAgeMs?: number,
): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.COOKIE_SECURE,
    path: kind === 'refresh' ? `${env.API_PREFIX}/auth` : '/',
    ...(maxAgeMs !== undefined ? { maxAge: maxAgeMs } : {}),
  };
}

export function setAuthCookies(
  res: Response,
  env: Pick<
    AppEnv,
    'COOKIE_SECURE' | 'API_PREFIX' | 'ACCESS_TOKEN_TTL_SECONDS' | 'REFRESH_TOKEN_TTL_SECONDS'
  >,
  tokens: { accessToken: string; refreshToken: string },
): void {
  res.cookie(
    ACCESS_COOKIE_NAME,
    tokens.accessToken,
    buildCookieOptions(env, 'access', env.ACCESS_TOKEN_TTL_SECONDS * 1000),
  );
  res.cookie(
    REFRESH_COOKIE_NAME,
    tokens.refreshToken,
    buildCookieOptions(env, 'refresh', env.REFRESH_TOKEN_TTL_SECONDS * 1000),
  );
}

export function clearAuthCookies(
  res: Response,
  env: Pick<AppEnv, 'COOKIE_SECURE' | 'API_PREFIX'>,
): void {
  res.clearCookie(ACCESS_COOKIE_NAME, buildCookieOptions(env, 'access'));
  res.clearCookie(REFRESH_COOKIE_NAME, buildCookieOptions(env, 'refresh'));
}
