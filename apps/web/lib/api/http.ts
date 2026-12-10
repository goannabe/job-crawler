import { z } from "zod";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
    readonly headers?: Record<string, string>,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function errorResponse(
  status: number,
  code: string,
  message: string,
  details?: unknown,
  headers?: Record<string, string>,
): Response {
  const error = details === undefined ? { code, message } : { code, message, details };
  return Response.json({ error }, { status, headers });
}

export function issuesToDetails(error: z.ZodError) {
  return error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
}

export function parseQuery<S extends z.ZodType>(req: Request, schema: S): z.output<S> {
  const raw: Record<string, string> = {};
  for (const [key, value] of new URL(req.url).searchParams) {
    if (value !== "" && !(key in raw)) raw[key] = value;
  }
  const result = schema.safeParse(raw);
  if (!result.success)
    throw new ApiError(
      400,
      "invalid_input",
      "Invalid query parameters",
      issuesToDetails(result.error),
    );
  return result.data;
}

export async function parseJsonBody<S extends z.ZodType>(
  req: Request,
  schema: S,
): Promise<z.output<S>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new ApiError(400, "invalid_json", "Request body must be valid JSON");
  }
  const result = schema.safeParse(raw);
  if (!result.success)
    throw new ApiError(400, "invalid_input", "Invalid request body", issuesToDetails(result.error));
  return result.data;
}

export function parseId(value: string, label = "id"): number {
  if (!/^\d{1,9}$/.test(value))
    throw new ApiError(400, "invalid_input", `${label} must be a positive integer`);
  const n = Number(value);
  if (n < 1) throw new ApiError(400, "invalid_input", `${label} must be a positive integer`);
  return n;
}
