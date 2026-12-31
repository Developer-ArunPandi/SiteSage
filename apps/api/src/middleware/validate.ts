import { API_ERROR_CODES } from '@sitesage/shared';
import type { NextFunction, Request, Response } from 'express';
import type { ZodType } from 'zod';
import { AppError } from '../lib/errors.js';

export interface RequestValidationSchemas {
  body?: ZodType;
  params?: ZodType;
  query?: ZodType;
}

export function validateRequest(schemas: RequestValidationSchemas) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const errors: Array<{ location: 'body' | 'params' | 'query'; path: string; message: string }> =
      [];

    if (schemas.body) {
      const result = schemas.body.safeParse(req.body);
      if (!result.success) {
        for (const issue of result.error.issues) {
          errors.push({ location: 'body', path: issue.path.join('.'), message: issue.message });
        }
      } else {
        req.body = result.data;
      }
    }

    if (schemas.params) {
      const result = schemas.params.safeParse(req.params);
      if (!result.success) {
        for (const issue of result.error.issues) {
          errors.push({ location: 'params', path: issue.path.join('.'), message: issue.message });
        }
      } else {
        req.params = result.data as Request['params'];
      }
    }

    if (schemas.query) {
      const result = schemas.query.safeParse(req.query);
      if (!result.success) {
        for (const issue of result.error.issues) {
          errors.push({ location: 'query', path: issue.path.join('.'), message: issue.message });
        }
      } else {
        req.query = result.data as Request['query'];
      }
    }

    if (errors.length > 0) {
      next(
        AppError.badRequest('Request validation failed.', errors, API_ERROR_CODES.VALIDATION_ERROR),
      );
      return;
    }

    next();
  };
}
