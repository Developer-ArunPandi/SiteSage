import { API_ERROR_CODES, type HealthStatus, type ReadinessStatus } from '@sitesage/shared';
import { Router, type Request, type Response } from 'express';
import { getDatabaseStatus, pingDatabase } from '../config/database.js';
import type { AppEnv } from '../config/env.js';
import { asyncHandler } from '../lib/async-handler.js';
import { sendError, sendSuccess } from '../lib/response.js';

export function createHealthRouter(
  env: Pick<AppEnv, 'NODE_ENV'>,
  options: { checkDatabasePing?: () => Promise<boolean> } = {},
) {
  const router = Router();
  const checkPing = options.checkDatabasePing ?? pingDatabase;

  router.get('/', (_req: Request, res: Response) => {
    const payload: HealthStatus = {
      status: 'ok',
      service: 'sitesage-api',
      version: '0.1.0',
      environment: env.NODE_ENV,
      uptimeSeconds: Math.floor(process.uptime()),
      database: getDatabaseStatus(),
    };
    sendSuccess(res, payload, 200);
  });

  router.get(
    '/ready',
    asyncHandler(async (_req: Request, res: Response) => {
      let ping = false;
      try {
        ping = await checkPing();
      } catch {
        ping = false;
      }

      const database = getDatabaseStatus();

      if (!ping) {
        const payload: ReadinessStatus = {
          status: 'not_ready',
          service: 'sitesage-api',
          database,
          ping: false,
        };
        sendError(
          res,
          503,
          API_ERROR_CODES.SERVICE_UNAVAILABLE,
          'Database connection is not ready.',
          payload,
        );
        return;
      }

      const payload: ReadinessStatus = {
        status: 'ready',
        service: 'sitesage-api',
        database,
        ping: true,
      };
      sendSuccess(res, payload, 200);
    }),
  );

  return router;
}
