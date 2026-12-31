import {
  adminListUsersQuerySchema,
  type AuthUser,
  type PaginatedResponse,
  updateUserRoleSchema,
  updateUserStatusSchema,
} from '@sitesage/shared';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import type { AppEnv } from '../config/env.js';
import { asyncHandler } from '../lib/async-handler.js';
import { AppError } from '../lib/errors.js';
import { sendSuccess } from '../lib/response.js';
import { createRequireAuth, requireRole } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import { User } from '../models/index.js';
import { revokeAllUserSessions, toAuthUser } from '../modules/auth/auth.service.js';

const objectIdParamsSchema = z.object({
  id: z.string().regex(/^[0-9a-f]{24}$/i, 'Invalid user identifier.'),
});

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function createAdminRouter(env: AppEnv) {
  const router = Router();
  const requireAuth = createRequireAuth(env);

  router.use(requireAuth, requireRole('ADMIN'));

  router.get(
    '/users',
    validateRequest({ query: adminListUsersQuerySchema }),
    asyncHandler(async (req: Request, res: Response) => {
      const { page, limit, role, search } = req.query as unknown as z.infer<
        typeof adminListUsersQuerySchema
      >;

      const filter: Record<string, unknown> = {};
      if (role) {
        filter.role = role;
      }
      if (search && search.length > 0) {
        const pattern = new RegExp(escapeRegex(search), 'i');
        filter.$or = [{ email: pattern }, { name: pattern }];
      }

      const skip = (page - 1) * limit;
      const [users, total] = await Promise.all([
        User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
        User.countDocuments(filter),
      ]);

      const payload: PaginatedResponse<AuthUser> = {
        items: users.map(toAuthUser),
        pagination: {
          page,
          limit,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / limit),
        },
      };

      sendSuccess(res, payload, 200);
    }),
  );

  router.patch(
    '/users/:id/role',
    validateRequest({ params: objectIdParamsSchema, body: updateUserRoleSchema }),
    asyncHandler(async (req: Request, res: Response) => {
      const targetId = req.params.id as string;
      const { role } = req.body as z.infer<typeof updateUserRoleSchema>;

      if (req.user?.id === targetId && role !== 'ADMIN') {
        throw AppError.badRequest('Administrators cannot remove their own ADMIN role.');
      }

      const updated = await User.findByIdAndUpdate(
        targetId,
        { $set: { role } },
        { returnDocument: 'after', runValidators: true },
      );
      if (!updated) {
        throw AppError.notFound('User not found.');
      }

      sendSuccess(res, { user: toAuthUser(updated) }, 200);
    }),
  );

  router.patch(
    '/users/:id/status',
    validateRequest({ params: objectIdParamsSchema, body: updateUserStatusSchema }),
    asyncHandler(async (req: Request, res: Response) => {
      const targetId = req.params.id as string;
      const { isActive } = req.body as z.infer<typeof updateUserStatusSchema>;

      if (req.user?.id === targetId && !isActive) {
        throw AppError.badRequest('Administrators cannot deactivate their own account.');
      }

      const updated = await User.findByIdAndUpdate(
        targetId,
        { $set: { isActive } },
        { returnDocument: 'after', runValidators: true },
      );
      if (!updated) {
        throw AppError.notFound('User not found.');
      }

      if (!isActive) {
        await revokeAllUserSessions(targetId);
      }

      sendSuccess(res, { user: toAuthUser(updated) }, 200);
    }),
  );

  return router;
}
