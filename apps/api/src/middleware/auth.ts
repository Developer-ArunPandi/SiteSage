import type { UserRole } from '@sitesage/shared';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import mongoose from 'mongoose';
import type { AppEnv } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { User } from '../models/index.js';
import { ACCESS_COOKIE_NAME } from '../modules/auth/auth.cookies.js';
import { verifyAccessToken } from '../modules/auth/auth.service.js';

export interface AuthenticatedActor {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthenticatedActor;
  }
}

function extractAccessToken(req: Request): string | undefined {
  const cookieToken = req.cookies?.[ACCESS_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.length > 0) {
    return cookieToken;
  }

  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer.length > 0) return bearer;
  }

  return undefined;
}

export function createRequireAuth(env: Pick<AppEnv, 'JWT_ACCESS_SECRET'>): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    void (async () => {
      const token = extractAccessToken(req);
      if (!token) {
        throw AppError.unauthorized('Authentication is required.');
      }

      const payload = verifyAccessToken(env, token);
      if (!mongoose.isValidObjectId(payload.sub)) {
        throw AppError.unauthorized('Invalid access token.');
      }
      const user = await User.findById(payload.sub).select('email name role isActive').lean();

      if (!user || !user.isActive) {
        throw AppError.unauthorized('Account is unavailable or deactivated.');
      }

      req.user = {
        id: user._id.toString(),
        email: user.email,
        name: user.name,
        role: user.role,
      };
      next();
    })().catch(next);
  };
}

export function requireRole(...allowedRoles: readonly UserRole[]): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(AppError.unauthorized('Authentication is required.'));
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(AppError.forbidden('You do not have permission to access this resource.'));
      return;
    }

    next();
  };
}

export function assertOwnershipOrAdmin(resourceOwnerId: string, actor: AuthenticatedActor): void {
  if (actor.role === 'ADMIN') return;
  if (resourceOwnerId !== actor.id) {
    throw AppError.forbidden('You do not have permission to access this resource.');
  }
}
