import { API_ERROR_CODES } from '@sitesage/shared';
import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { ZodError } from 'zod';
import type { AppEnv } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { sendError } from '../lib/response.js';

function getErrorProperty(err: unknown, key: string): unknown {
  if (typeof err === 'object' && err !== null && key in err) {
    return (err as Record<string, unknown>)[key];
  }
  return undefined;
}

export function createErrorHandler(env: Pick<AppEnv, 'NODE_ENV'>) {
  return (err: unknown, _req: Request, res: Response, _next: NextFunction): void => {
    if (err instanceof AppError) {
      sendError(res, err.statusCode, err.code, err.message, err.details);
      return;
    }

    if (err instanceof ZodError) {
      const details = err.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
      sendError(res, 400, API_ERROR_CODES.VALIDATION_ERROR, 'Request validation failed.', details);
      return;
    }

    if (err instanceof mongoose.Error.ValidationError) {
      const details = Object.values(err.errors).map((issue) => ({
        path: issue.path,
        message: issue.message,
      }));
      sendError(res, 400, API_ERROR_CODES.VALIDATION_ERROR, 'Data validation failed.', details);
      return;
    }

    if (err instanceof mongoose.Error.CastError) {
      sendError(res, 400, API_ERROR_CODES.INVALID_ID, 'Provided identifier format is invalid.');
      return;
    }

    const mongoCode = getErrorProperty(err, 'code');
    if (mongoCode === 11000) {
      sendError(
        res,
        409,
        API_ERROR_CODES.CONFLICT,
        'A resource with the provided unique value already exists.',
      );
      return;
    }

    const status = getErrorProperty(err, 'status');
    const type = getErrorProperty(err, 'type');

    if (err instanceof SyntaxError && (status === 400 || type === 'entity.parse.failed')) {
      sendError(res, 400, API_ERROR_CODES.INVALID_JSON, 'Request body contains malformed JSON.');
      return;
    }

    if (status === 413 || type === 'entity.too.large') {
      sendError(
        res,
        413,
        API_ERROR_CODES.PAYLOAD_TOO_LARGE,
        'Request body exceeds the maximum allowed size of 1 MB.',
      );
      return;
    }

    if (env.NODE_ENV !== 'test') {
      console.error('[sitesage-api] Unhandled error:', err);
    }

    sendError(res, 500, API_ERROR_CODES.INTERNAL_SERVER_ERROR, 'An unexpected error occurred.');
  };
}
