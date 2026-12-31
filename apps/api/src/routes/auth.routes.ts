import { loginSchema, registerSchema } from '@sitesage/shared';
import { Router, type Request, type Response } from 'express';
import type { AppEnv } from '../config/env.js';
import { asyncHandler } from '../lib/async-handler.js';
import { AppError } from '../lib/errors.js';
import { sendSuccess } from '../lib/response.js';
import { createRequireAuth } from '../middleware/auth.js';
import { createAuthRateLimiter, createRateLimiter } from '../middleware/security.js';
import { validateRequest } from '../middleware/validate.js';
import { User } from '../models/index.js';
import {
  clearAuthCookies,
  REFRESH_COOKIE_NAME,
  setAuthCookies,
} from '../modules/auth/auth.cookies.js';
import {
  loginUser,
  registerUser,
  revokeAllUserSessions,
  revokeRefreshSession,
  rotateRefreshSession,
  toAuthUser,
} from '../modules/auth/auth.service.js';

function getSessionContext(req: Request) {
  return {
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
    ipAddress: req.ip ?? null,
  };
}

export function createAuthRouter(env: AppEnv) {
  const router = Router();
  const requireAuth = createRequireAuth(env);
  const authLimiter = createAuthRateLimiter(env);
  const refreshLimiter = createRateLimiter(env);

  router.post(
    '/register',
    authLimiter,
    validateRequest({ body: registerSchema }),
    asyncHandler(async (req: Request, res: Response) => {
      const { user, tokens } = await registerUser(env, req.body, getSessionContext(req));
      setAuthCookies(res, env, tokens);
      sendSuccess(res, { user }, 201);
    }),
  );

  router.post(
    '/login',
    authLimiter,
    validateRequest({ body: loginSchema }),
    asyncHandler(async (req: Request, res: Response) => {
      const { user, tokens } = await loginUser(env, req.body, getSessionContext(req));
      setAuthCookies(res, env, tokens);
      sendSuccess(res, { user }, 200);
    }),
  );

  router.post(
    '/refresh',
    refreshLimiter,
    asyncHandler(async (req: Request, res: Response) => {
      const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
      if (typeof rawRefreshToken !== 'string' || rawRefreshToken.length === 0) {
        clearAuthCookies(res, env);
        throw AppError.unauthorized('Refresh token is missing.');
      }

      try {
        const { user, tokens } = await rotateRefreshSession(
          env,
          rawRefreshToken,
          getSessionContext(req),
        );
        setAuthCookies(res, env, tokens);
        sendSuccess(res, { user }, 200);
      } catch (err) {
        clearAuthCookies(res, env);
        throw err;
      }
    }),
  );

  router.post(
    '/logout',
    asyncHandler(async (req: Request, res: Response) => {
      const rawRefreshToken =
        typeof req.cookies?.[REFRESH_COOKIE_NAME] === 'string'
          ? req.cookies[REFRESH_COOKIE_NAME]
          : undefined;
      await revokeRefreshSession(rawRefreshToken);
      clearAuthCookies(res, env);
      sendSuccess(res, { loggedOut: true }, 200);
    }),
  );

  router.post(
    '/logout-all',
    requireAuth,
    asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) {
        throw AppError.unauthorized();
      }
      await revokeAllUserSessions(req.user.id);
      clearAuthCookies(res, env);
      sendSuccess(res, { loggedOutAll: true }, 200);
    }),
  );

  router.get(
    '/me',
    requireAuth,
    asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) {
        throw AppError.unauthorized();
      }
      const user = await User.findById(req.user.id);
      if (!user || !user.isActive) {
        clearAuthCookies(res, env);
        throw AppError.unauthorized('Account is unavailable.');
      }
      sendSuccess(res, { user: toAuthUser(user) }, 200);
    }),
  );

  return router;
}
