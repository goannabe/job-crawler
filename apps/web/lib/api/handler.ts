import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  ServiceUnavailableError,
  UpstreamError,
} from "@ujc/core/errors";
import type { SessionUser } from "@ujc/core/auth";
import { optionalUser, requireAdmin, requireUser } from "./admin";
import { checkSameOrigin } from "./csrf";
import { ApiError, errorResponse } from "./http";
import { checkRateLimit, rateLimitHeaders, type RateLimitKind } from "./rate-limit";

export interface RouteOptions {
  limit: RateLimitKind;
  admin?: boolean;
  user?: boolean;
  viewer?: boolean;
  csrf?: boolean;
}

const VIEWER_HEADERS = { "Cache-Control": "private, no-store", Vary: "Cookie" };

export function toErrorResponse(err: unknown): Response {
  if (err instanceof ApiError)
    return errorResponse(err.status, err.code, err.message, err.details, err.headers);
  if (err instanceof NotFoundError) return errorResponse(404, err.code, err.message);
  if (err instanceof ConflictError) return errorResponse(409, err.code, err.message, err.details);
  if (err instanceof BadRequestError) return errorResponse(400, err.code, err.message);
  if (err instanceof ServiceUnavailableError) return errorResponse(503, err.code, err.message);
  if (err instanceof UpstreamError) return errorResponse(502, err.code, err.message);
  console.error("unhandled API error:", err);
  return errorResponse(500, "internal_error", "Internal server error");
}

export function apiRoute<Ctx = unknown>(
  options: RouteOptions,
  fn: (req: Request, ctx: Ctx, user: SessionUser | null) => Promise<Response>,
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
        if (options.csrf !== false) checkSameOrigin(req);
        const user = options.admin
          ? await requireAdmin(req)
          : options.user
            ? await requireUser(req)
            : options.viewer
              ? await optionalUser(req)
              : null;
        response = await fn(req, ctx, user);
      } catch (err) {
        response = toErrorResponse(err);
      }
    }
    for (const [k, v] of Object.entries(headers))
      if (!response.headers.has(k)) response.headers.set(k, v);
    if (options.viewer)
      for (const [k, v] of Object.entries(VIEWER_HEADERS)) response.headers.set(k, v);
    return response;
  };
}

export async function enforceUserLimit(
  req: Request,
  kind: RateLimitKind,
  userId: string,
  message = "Too many requests, slow down",
): Promise<void> {
  const result = await checkRateLimit(req, kind, undefined, undefined, undefined, userId);
  if (result.allowed) return;
  throw new ApiError(429, "rate_limited", message, undefined, {
    ...rateLimitHeaders(result),
    "Retry-After": String(result.retryAfterSeconds),
  });
}
