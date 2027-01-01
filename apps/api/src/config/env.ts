import { randomBytes } from 'node:crypto';
import { API_PREFIX } from '@sitesage/shared';
import { z } from 'zod';

const API_PREFIX_PATTERN = /^\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+$/;
const DEFAULT_DEV_MONGODB_URI = 'mongodb://127.0.0.1:27017/sitesage';
const DEFAULT_CORS_ORIGIN = 'http://localhost:5173';

function isValidMongoUri(value: string): boolean {
  return value.startsWith('mongodb://') || value.startsWith('mongodb+srv://');
}

export function parseCorsOrigins(raw: string): string[] {
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}

function areValidOrigins(raw: string): boolean {
  const origins = parseCorsOrigins(raw);
  if (origins.length === 0) return false;

  return origins.every((origin) => {
    if (origin === '*') return false;
    try {
      const parsed = new URL(origin);
      return (
        (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
        parsed.pathname === '/' &&
        parsed.search === '' &&
        parsed.hash === ''
      );
    } catch {
      return false;
    }
  });
}

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    API_PREFIX: z
      .string()
      .trim()
      .regex(
        API_PREFIX_PATTERN,
        'API_PREFIX must start with "/", contain only safe path segments, and have no trailing or double slashes',
      )
      .default(API_PREFIX),
    MONGODB_URI: z
      .string()
      .trim()
      .optional()
      .refine((value) => value === undefined || value.length === 0 || isValidMongoUri(value), {
        message: 'MONGODB_URI must start with "mongodb://" or "mongodb+srv://"',
      }),
    CORS_ORIGIN: z
      .string()
      .trim()
      .refine(areValidOrigins, {
        message:
          'CORS_ORIGIN must be one or more comma-separated http(s) origins without wildcards, paths, queries, or fragments',
      })
      .default(DEFAULT_CORS_ORIGIN),
    RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).max(86_400_000).default(900_000),
    RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().min(1).max(100_000).default(100),
    AUTH_RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().min(1).max(10_000).default(20),
    AUDIT_SUBMIT_RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().min(1).max(10_000).default(30),
    TRUST_PROXY: z
      .enum(['true', 'false'])
      .optional()
      .transform((value) => value === 'true'),
    JWT_ACCESS_SECRET: z.string().trim().optional(),
    JWT_REFRESH_SECRET: z.string().trim().optional(),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(86_400).default(900),
    REFRESH_TOKEN_TTL_SECONDS: z.coerce.number().int().min(300).max(2_592_000).default(604_800),
    BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(14).default(12),
    COOKIE_SECURE: z.enum(['true', 'false']).optional(),
    SCANNER_TIMEOUT_MS: z.coerce.number().int().min(5_000).max(120_000).default(45_000),
    SCANNER_MAX_REDIRECTS: z.coerce.number().int().min(0).max(10).default(5),
    SCANNER_MAX_CONCURRENT: z.coerce.number().int().min(1).max(10).default(2),
    SCANNER_DISABLE_CHROMIUM_SANDBOX: z
      .enum(['true', 'false'])
      .optional()
      .transform((value) => value === 'true'),
  })
  .superRefine((data, ctx) => {
    const isProd = data.NODE_ENV === 'production';

    if (isProd && (!data.MONGODB_URI || data.MONGODB_URI.length === 0)) {
      ctx.addIssue({
        code: 'custom',
        path: ['MONGODB_URI'],
        message: 'MONGODB_URI is required when NODE_ENV is "production"',
      });
    }

    if (isProd && (!data.JWT_ACCESS_SECRET || data.JWT_ACCESS_SECRET.length < 32)) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_ACCESS_SECRET'],
        message: 'JWT_ACCESS_SECRET (>= 32 chars) is required when NODE_ENV is "production"',
      });
    }

    if (isProd && (!data.JWT_REFRESH_SECRET || data.JWT_REFRESH_SECRET.length < 32)) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_REFRESH_SECRET'],
        message: 'JWT_REFRESH_SECRET (>= 32 chars) is required when NODE_ENV is "production"',
      });
    }

    if (!isProd && data.JWT_ACCESS_SECRET && data.JWT_ACCESS_SECRET.length < 32) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_ACCESS_SECRET'],
        message: 'JWT_ACCESS_SECRET must be at least 32 characters when provided',
      });
    }

    if (!isProd && data.JWT_REFRESH_SECRET && data.JWT_REFRESH_SECRET.length < 32) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_REFRESH_SECRET'],
        message: 'JWT_REFRESH_SECRET must be at least 32 characters when provided',
      });
    }

    if (
      data.JWT_ACCESS_SECRET &&
      data.JWT_REFRESH_SECRET &&
      data.JWT_ACCESS_SECRET === data.JWT_REFRESH_SECRET
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_REFRESH_SECRET'],
        message: 'JWT_REFRESH_SECRET must be distinct from JWT_ACCESS_SECRET',
      });
    }
  });

export interface AppEnv {
  NODE_ENV: 'development' | 'test' | 'production';
  API_PORT: number;
  API_PREFIX: string;
  MONGODB_URI: string;
  CORS_ORIGIN: string;
  CORS_ORIGINS: string[];
  RATE_LIMIT_WINDOW_MS: number;
  RATE_LIMIT_MAX_REQUESTS: number;
  AUTH_RATE_LIMIT_MAX_REQUESTS: number;
  AUDIT_SUBMIT_RATE_LIMIT_MAX_REQUESTS: number;
  TRUST_PROXY: boolean;
  JWT_ACCESS_SECRET: string;
  JWT_REFRESH_SECRET: string;
  ACCESS_TOKEN_TTL_SECONDS: number;
  REFRESH_TOKEN_TTL_SECONDS: number;
  BCRYPT_ROUNDS: number;
  COOKIE_SECURE: boolean;
  SCANNER_TIMEOUT_MS: number;
  SCANNER_MAX_REDIRECTS: number;
  SCANNER_MAX_CONCURRENT: number;
  SCANNER_DISABLE_CHROMIUM_SANDBOX: boolean;
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }

  const mongodbUri =
    parsed.data.MONGODB_URI && parsed.data.MONGODB_URI.length > 0
      ? parsed.data.MONGODB_URI
      : DEFAULT_DEV_MONGODB_URI;

  const isProd = parsed.data.NODE_ENV === 'production';

  // Generate ephemeral process-local secrets only outside production so no weak
  // hardcoded fallback secret exists in source control.
  const accessSecret =
    parsed.data.JWT_ACCESS_SECRET && parsed.data.JWT_ACCESS_SECRET.length >= 32
      ? parsed.data.JWT_ACCESS_SECRET
      : randomBytes(32).toString('hex');

  const refreshSecret =
    parsed.data.JWT_REFRESH_SECRET && parsed.data.JWT_REFRESH_SECRET.length >= 32
      ? parsed.data.JWT_REFRESH_SECRET
      : randomBytes(32).toString('hex');

  const cookieSecure =
    parsed.data.COOKIE_SECURE !== undefined ? parsed.data.COOKIE_SECURE === 'true' : isProd;

  return {
    NODE_ENV: parsed.data.NODE_ENV,
    API_PORT: parsed.data.API_PORT,
    API_PREFIX: parsed.data.API_PREFIX,
    MONGODB_URI: mongodbUri,
    CORS_ORIGIN: parsed.data.CORS_ORIGIN,
    CORS_ORIGINS: parseCorsOrigins(parsed.data.CORS_ORIGIN),
    RATE_LIMIT_WINDOW_MS: parsed.data.RATE_LIMIT_WINDOW_MS,
    RATE_LIMIT_MAX_REQUESTS: parsed.data.RATE_LIMIT_MAX_REQUESTS,
    AUTH_RATE_LIMIT_MAX_REQUESTS: parsed.data.AUTH_RATE_LIMIT_MAX_REQUESTS,
    AUDIT_SUBMIT_RATE_LIMIT_MAX_REQUESTS: parsed.data.AUDIT_SUBMIT_RATE_LIMIT_MAX_REQUESTS,
    TRUST_PROXY: parsed.data.TRUST_PROXY,
    JWT_ACCESS_SECRET: accessSecret,
    JWT_REFRESH_SECRET: refreshSecret,
    ACCESS_TOKEN_TTL_SECONDS: parsed.data.ACCESS_TOKEN_TTL_SECONDS,
    REFRESH_TOKEN_TTL_SECONDS: parsed.data.REFRESH_TOKEN_TTL_SECONDS,
    BCRYPT_ROUNDS: parsed.data.BCRYPT_ROUNDS,
    COOKIE_SECURE: cookieSecure,
    SCANNER_TIMEOUT_MS: parsed.data.SCANNER_TIMEOUT_MS,
    SCANNER_MAX_REDIRECTS: parsed.data.SCANNER_MAX_REDIRECTS,
    SCANNER_MAX_CONCURRENT: parsed.data.SCANNER_MAX_CONCURRENT,
    SCANNER_DISABLE_CHROMIUM_SANDBOX: parsed.data.SCANNER_DISABLE_CHROMIUM_SANDBOX,
  };
}
