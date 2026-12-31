import { API_ERROR_CODES, type ApiErrorCode } from '@sitesage/shared';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ApiErrorCode | string;
  public readonly details?: unknown;
  public readonly isOperational: boolean;

  constructor(options: {
    statusCode: number;
    code: ApiErrorCode | string;
    message: string;
    details?: unknown;
    isOperational?: boolean;
  }) {
    super(options.message);
    this.name = 'AppError';
    this.statusCode = options.statusCode;
    this.code = options.code;
    this.details = options.details;
    this.isOperational = options.isOperational ?? true;
    Object.setPrototypeOf(this, new.target.prototype);
  }

  static badRequest(
    message: string,
    details?: unknown,
    code: ApiErrorCode = API_ERROR_CODES.BAD_REQUEST,
  ) {
    return new AppError({ statusCode: 400, code, message, details });
  }

  static unauthorized(message = 'Authentication is required.') {
    return new AppError({ statusCode: 401, code: API_ERROR_CODES.UNAUTHORIZED, message });
  }

  static forbidden(message = 'You do not have permission to perform this action.') {
    return new AppError({ statusCode: 403, code: API_ERROR_CODES.FORBIDDEN, message });
  }

  static notFound(message = 'The requested resource was not found.') {
    return new AppError({ statusCode: 404, code: API_ERROR_CODES.NOT_FOUND, message });
  }

  static conflict(message = 'A resource with the provided unique value already exists.') {
    return new AppError({ statusCode: 409, code: API_ERROR_CODES.CONFLICT, message });
  }

  static tooManyRequests(message = 'Too many requests. Please try again later.') {
    return new AppError({ statusCode: 429, code: API_ERROR_CODES.RATE_LIMIT_EXCEEDED, message });
  }

  static serviceUnavailable(message = 'Service is temporarily unavailable.') {
    return new AppError({ statusCode: 503, code: API_ERROR_CODES.SERVICE_UNAVAILABLE, message });
  }
}
