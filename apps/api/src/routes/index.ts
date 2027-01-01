import type { ApiInfo } from '@sitesage/shared';
import { Router, type Request, type Response } from 'express';
import type { AppEnv } from '../config/env.js';
import { sendSuccess } from '../lib/response.js';
import { createAdminRouter } from './admin.routes.js';
import { type AuditsRouterOptions, createAuditsRouter } from './audits.routes.js';
import { createAuthRouter } from './auth.routes.js';
import { createHealthRouter } from './health.routes.js';

export interface ApiRouterOptions extends AuditsRouterOptions {
  checkDatabasePing?: () => Promise<boolean>;
}

export function createApiRouter(env: AppEnv, options: ApiRouterOptions = {}) {
  const router = Router();

  router.get('/', (_req: Request, res: Response) => {
    const info: ApiInfo = {
      name: 'SiteSage API',
      version: '0.1.0',
      prefix: env.API_PREFIX,
      status: 'operational',
      endpoints: {
        health: `${env.API_PREFIX}/health`,
        readiness: `${env.API_PREFIX}/health/ready`,
      },
    };
    sendSuccess(res, info, 200);
  });

  router.use('/health', createHealthRouter(env, options));
  router.use('/auth', createAuthRouter(env));
  router.use('/admin', createAdminRouter(env));
  router.use('/audits', createAuditsRouter(env, options));

  return router;
}
