import type { ApiErrorCode, ApiErrorResponse, ApiMeta, ApiSuccessResponse } from '@sitesage/shared';
import type { Response } from 'express';

export function createMeta(res?: Response): ApiMeta {
  const requestId =
    res && typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;
  return requestId
    ? { timestamp: new Date().toISOString(), requestId }
    : { timestamp: new Date().toISOString() };
}

export function sendSuccess<T>(
  res: Response,
  data: T,
  statusCode = 200,
): Response<ApiSuccessResponse<T>> {
  return res.status(statusCode).json({
    success: true,
    data,
    meta: createMeta(res),
  });
}

export function sendError(
  res: Response,
  statusCode: number,
  code: ApiErrorCode | string,
  message: string,
  details?: unknown,
): Response<ApiErrorResponse> {
  return res.status(statusCode).json({
    success: false,
    error: details !== undefined ? { code, message, details } : { code, message },
    meta: createMeta(res),
  });
}
