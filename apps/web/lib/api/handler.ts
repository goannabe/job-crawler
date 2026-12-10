import { BadRequestError, ConflictError, NotFoundError } from "@ujc/core/errors";
import { requireAdmin } from "./admin";
import { ApiError, errorResponse } from "./http";
import { checkRateLimit, rateLimitHeaders, type RateLimitKind } from "./rate-limit";

export interface RouteOptions {
  limit: RateLimitKind;
  admin?: boolean;
}

export function toErrorResponse(err: unknown): Response {
  if (err instanceof ApiError)
    return errorResponse(err.status, err.code, err.message, err.details, err.headers);
  if (err instanceof NotFoundError) return errorResponse(404, err.code, err.message);
  if (err instanceof ConflictError) return errorResponse(409, err.code, err.message, err.details);
  if (err instanceof BadRequestError) return errorResponse(400, err.code, err.message);
  console.error("unhandled API error:", err);
  return errorResponse(500, "internal_error", "Internal server error");
}

export function apiRoute<Ctx = unknown>(
  options: RouteOptions,
  fn: (req: Request, ctx: Ctx) => Promise<Response>,
) {
  return async (req: Request, ctx: Ctx): Promise<Response> => {
    const limited = await checkRateLimit(req, options.limit);
    const headers = limited ? rateLimitHeaders(limited) : {};
    let response: Response;
    if (limited && !limited.allowed) {
      response = errorResponse(429, "rate_limited", "Too many requests, slow down", undefined, {
        "Retry-After": String(limited.retryAfterSeconds),
      });
    } else {
      try {
        if (options.admin) requireAdmin(req);
        response = await fn(req, ctx);
      } catch (err) {
        response = toErrorResponse(err);
      }
    }
    for (const [k, v] of Object.entries(headers)) response.headers.set(k, v);
    return response;
  };
}
