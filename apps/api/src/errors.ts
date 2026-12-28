import type { ErrorCode } from '@accounting/contracts';

/**
 * 统一 HTTP 错误（02 §3.8）：`{ error: { code, message, details? } }`。
 * 路由/中间件里直接 throw HttpError，由 createApp 的 onError 统一转成响应。
 */
export class HttpError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly details?: unknown;

  constructor(status: number, code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function validationError(details?: unknown, message = 'request validation failed'): HttpError {
  return new HttpError(400, 'VALIDATION', message, details);
}

export function unauthorized(message = 'authentication required'): HttpError {
  return new HttpError(401, 'UNAUTHORIZED', message);
}

export function notFound(message = 'resource not found'): HttpError {
  return new HttpError(404, 'NOT_FOUND', message);
}

export function conflict(message = 'conflict'): HttpError {
  return new HttpError(409, 'CONFLICT', message);
}

/** 组装统一错误体为原生 Response（不依赖 Hono 的 status 字面量类型）。 */
export function errorResponse(status: number, code: ErrorCode, message: string, details?: unknown): Response {
  const error: { code: ErrorCode; message: string; details?: unknown } = { code, message };
  if (details !== undefined) error.details = details;
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'Cache-Control': 'no-store' },
  });
}
