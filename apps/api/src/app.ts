import cookieParser from 'cookie-parser';
import express from 'express';
import type { AppEnv } from './config/env.js';
import { createErrorHandler } from './middleware/error-handler.js';
import { notFoundHandler } from './middleware/not-found.js';
import { requestIdMiddleware } from './middleware/request-id.js';
import {
  createCorsMiddleware,
  createRateLimiter,
  createSecurityHeaders,
} from './middleware/security.js';
import { type ApiRouterOptions, createApiRouter } from './routes/index.js';

export { createErrorHandler } from './middleware/error-handler.js';

export type CreateAppOptions = ApiRouterOptions;

export function createApp(env: AppEnv, options: CreateAppOptions = {}) {
  const app = express();

  app.disable('x-powered-by');
  if (env.TRUST_PROXY) {
    app.set('trust proxy', 1);
  }

  app.use(requestIdMiddleware);
  app.use(createSecurityHeaders());
  app.use(createCorsMiddleware(env.CORS_ORIGINS));
  app.use(createRateLimiter(env));
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));

  app.use(env.API_PREFIX, createApiRouter(env, options));

  app.use(notFoundHandler);
  app.use(createErrorHandler(env));

  return app;
}
