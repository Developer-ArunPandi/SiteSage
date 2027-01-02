import {
  createAuditSchema,
  listAuditsQuerySchema,
  listFindingsQuerySchema,
  type ListAuditsQuery,
  type ListFindingsQuery,
} from '@sitesage/shared';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import type { AppEnv } from '../config/env.js';
import { asyncHandler } from '../lib/async-handler.js';
import { AppError } from '../lib/errors.js';
import { sendSuccess } from '../lib/response.js';
import { createRequireAuth } from '../middleware/auth.js';
import { createAuditSubmitRateLimiter } from '../middleware/security.js';
import { validateRequest } from '../middleware/validate.js';
import {
  createAuditSubmission,
  deleteAuditByIdForActor,
  getAuditByIdForActor,
  getUserAuditStats,
  listAuditFindingsForActor,
  listUserAudits,
} from '../modules/audits/audits.service.js';
import {
  createScanOrchestrator,
  type ScanOrchestratorOptions,
} from '../modules/scanner/scan-orchestrator.js';

const objectIdParamsSchema = z.object({
  id: z.string().regex(/^[0-9a-f]{24}$/i, 'Invalid audit identifier.'),
});

export interface AuditsRouterOptions {
  scannerOptions?: ScanOrchestratorOptions;
}

export function createAuditsRouter(env: AppEnv, options: AuditsRouterOptions = {}) {
  const router = Router();
  const requireAuth = createRequireAuth(env);
  const submitLimiter = createAuditSubmitRateLimiter(env);
  const orchestrator = createScanOrchestrator(env, options.scannerOptions);

  router.use(requireAuth);

  router.get(
    '/stats',
    asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw AppError.unauthorized();
      const stats = await getUserAuditStats(req.user);
      sendSuccess(res, stats, 200);
    }),
  );

  router.get(
    '/',
    validateRequest({ query: listAuditsQuerySchema }),
    asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw AppError.unauthorized();
      const query = req.query as unknown as ListAuditsQuery;
      const result = await listUserAudits(req.user, query);
      sendSuccess(res, result, 200);
    }),
  );

  router.post(
    '/',
    submitLimiter,
    validateRequest({ body: createAuditSchema }),
    asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw AppError.unauthorized();
      const { url } = req.body as z.infer<typeof createAuditSchema>;
      const audit = await createAuditSubmission(req.user, url);
      sendSuccess(res, { audit }, 201);
    }),
  );

  router.post(
    '/:id/scan',
    submitLimiter,
    validateRequest({ params: objectIdParamsSchema }),
    asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw AppError.unauthorized();
      const audit = await orchestrator.startAuditScan(req.user, req.params.id as string);
      sendSuccess(res, { audit }, 202);
    }),
  );

  router.get(
    '/:id/findings',
    validateRequest({ params: objectIdParamsSchema, query: listFindingsQuerySchema }),
    asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw AppError.unauthorized();
      const query = req.query as unknown as ListFindingsQuery;
      const result = await listAuditFindingsForActor(req.user, req.params.id as string, query);
      sendSuccess(res, result, 200);
    }),
  );

  router.get(
    '/:id',
    validateRequest({ params: objectIdParamsSchema }),
    asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw AppError.unauthorized();
      const audit = await getAuditByIdForActor(req.user, req.params.id as string);
      sendSuccess(res, { audit }, 200);
    }),
  );

  router.delete(
    '/:id',
    validateRequest({ params: objectIdParamsSchema }),
    asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw AppError.unauthorized();
      const result = await deleteAuditByIdForActor(req.user, req.params.id as string);
      sendSuccess(res, result, 200);
    }),
  );

  return router;
}
