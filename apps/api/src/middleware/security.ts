import { API_ERROR_CODES } from '@sitesage/shared';
import cors from 'cors';
import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import type { AppEnv } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { sendError } from '../lib/response.js';

export function createSecurityHeaders(): RequestHandler {
  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginResourcePolicy: { policy: 'same-site' },
  });
}

export function createCorsMiddleware(allowedOrigins: readonly string[]): RequestHandler {
  const allowSet = new Set(allowedOrigins);

  return cors({
    origin(origin, callback) {
      // Allow non-browser / server-to-server requests without an Origin header.
      if (!origin || allowSet.has(origin)) {
        callback(null, true);
        return;
      }
      callback(
        new AppError({
          statusCode: 403,
          code: API_ERROR_CODES.CORS_FORBIDDEN,
          message: 'Origin is not allowed by CORS policy.',
        }),
      );
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id'],
    maxAge: 600,
  });
}

export function createRateLimiter(
  env: Pick<AppEnv, 'RATE_LIMIT_WINDOW_MS' | 'RATE_LIMIT_MAX_REQUESTS'>,
): RequestHandler {
  return rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    limit: env.RATE_LIMIT_MAX_REQUESTS,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler(_req, res) {
      sendError(
        res,
        429,
        API_ERROR_CODES.RATE_LIMIT_EXCEEDED,
        'Too many requests. Please try again later.',
      );
    },
  });
}

export function createAuthRateLimiter(
  env: Pick<AppEnv, 'RATE_LIMIT_WINDOW_MS' | 'AUTH_RATE_LIMIT_MAX_REQUESTS'>,
): RequestHandler {
  return rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    limit: env.AUTH_RATE_LIMIT_MAX_REQUESTS,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler(_req, res) {
      sendError(
        res,
        429,
        API_ERROR_CODES.RATE_LIMIT_EXCEEDED,
        'Too many authentication attempts. Please try again later.',
      );
    },
  });
}

export function createAuditSubmitRateLimiter(
  env: Pick<AppEnv, 'RATE_LIMIT_WINDOW_MS' | 'AUDIT_SUBMIT_RATE_LIMIT_MAX_REQUESTS'>,
): RequestHandler {
  return rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    limit: env.AUDIT_SUBMIT_RATE_LIMIT_MAX_REQUESTS,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler(_req, res) {
      sendError(
        res,
        429,
        API_ERROR_CODES.RATE_LIMIT_EXCEEDED,
        'Too many audit submissions. Please try again later.',
      );
    },
  });
}
