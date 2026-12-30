import express, { type NextFunction, type Request, type Response } from 'express';
import type { ApiErrorResponse, ApiSuccessResponse, HealthStatus } from '@sitesage/shared';
import type { AppEnv } from './config/env.js';

function createMeta() {
  return {
    timestamp: new Date().toISOString(),
  };
}

function getErrorProperty(err: unknown, key: string): unknown {
  if (typeof err === 'object' && err !== null && key in err) {
    return (err as Record<string, unknown>)[key];
  }
  return undefined;
}

export function createErrorHandler(env: Pick<AppEnv, 'NODE_ENV'>) {
  return (err: unknown, _req: Request, res: Response<ApiErrorResponse>, _next: NextFunction) => {
    const status = getErrorProperty(err, 'status');
    const type = getErrorProperty(err, 'type');

    if (err instanceof SyntaxError && (status === 400 || type === 'entity.parse.failed')) {
      res.status(400).json({
        success: false,
        error: {
          code: 'INVALID_JSON',
          message: 'Request body contains malformed JSON.',
        },
        meta: createMeta(),
      });
      return;
    }

    if (status === 413 || type === 'entity.too.large') {
      res.status(413).json({
        success: false,
        error: {
          code: 'PAYLOAD_TOO_LARGE',
          message: 'Request body exceeds the maximum allowed size of 1 MB.',
        },
        meta: createMeta(),
      });
      return;
    }

    if (env.NODE_ENV !== 'test') {
      console.error('[sitesage-api] Unhandled error:', err);
    }

    res.status(500).json({
      success: false,
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred.',
      },
      meta: createMeta(),
    });
  };
}

export function createApp(env: AppEnv) {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get(
    `${env.API_PREFIX}/health`,
    (_req: Request, res: Response<ApiSuccessResponse<HealthStatus>>) => {
      res.status(200).json({
        success: true,
        data: {
          status: 'ok',
          service: 'sitesage-api',
          version: '0.1.0',
          environment: env.NODE_ENV,
          uptimeSeconds: Math.floor(process.uptime()),
        },
        meta: createMeta(),
      });
    },
  );

  app.use((_req: Request, res: Response<ApiErrorResponse>) => {
    res.status(404).json({
      success: false,
      error: {
        code: 'NOT_FOUND',
        message: 'The requested endpoint does not exist.',
      },
      meta: createMeta(),
    });
  });

  app.use(createErrorHandler(env));

  return app;
}
