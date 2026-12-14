import {
  checkRateLimit,
  peekRateLimit,
  rateLimitHeaders,
  type RateLimitKind,
  type RateLimitStore,
} from "./rate-limit";

export const SIGN_UP_FAILED_MESSAGE =
  "Could not create an account with those details. If you already have one, sign in instead.";

export function authRateKind(req: Request): RateLimitKind | null {
  if (req.method !== "POST") return null;
  const path = normalisePath(new URL(req.url).pathname);
  if (path === "/api/auth/sign-in/email") return "authSignIn";
  if (path === "/api/auth/sign-up/email") return "authSignUp";
  return null;
}

export function normalisePath(pathname: string): string {
  let decoded = pathname;
  for (let i = 0; i < 3; i++) {
    try {
      const next = decodeURIComponent(decoded);
      if (next === decoded) break;
      decoded = next;
    } catch {
      break;
    }
  }
  return decoded
    .toLowerCase()
    .replace(/\/{2,}/g, "/")
    .replace(/\/+$/, "");
}

export async function genericSignUpFailure(req: Request, res: Response): Promise<Response> {
  if (authRateKind(req) !== "authSignUp" || res.status !== 422) return res;
  const body = (await res
    .clone()
    .json()
    .catch(() => null)) as { code?: unknown } | null;
  if (typeof body?.code !== "string" || !body.code.startsWith("USER_ALREADY_EXISTS")) return res;
  return Response.json(
    { code: "SIGN_UP_FAILED", message: SIGN_UP_FAILED_MESSAGE },
    { status: 422 },
  );
}

export const MAX_BODY_BYTES = 4096;
const MAX_EMAIL_LENGTH = 254;

type Body = { ok: true; text: string } | { ok: false; reason: "too_large" | "unreadable" };

async function readCapped(req: Request): Promise<Body> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES)
    return { ok: false, reason: "too_large" };
  const body = req.clone().body;
  if (!body) return { ok: false, reason: "unreadable" };
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        void reader.cancel().catch(() => {});
        return { ok: false, reason: "too_large" };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, reason: "unreadable" };
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return { ok: true, text: new TextDecoder().decode(merged) };
}

export type SignInSubject =
  { ok: true; subject: string } | { ok: false; status: 400 | 413; code: string; message: string };

export async function signInEmailSubject(req: Request): Promise<SignInSubject> {
  const body = await readCapped(req);
  if (!body.ok) {
    return body.reason === "too_large"
      ? { ok: false, status: 413, code: "BODY_TOO_LARGE", message: "That request was too large." }
      : {
          ok: false,
          status: 400,
          code: "INVALID_REQUEST",
          message: "Enter your email and password.",
        };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(body.text);
  } catch {
    parsed = null;
  }
  const email = (parsed as { email?: unknown } | null)?.email;
  const normal = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!normal || normal.length > MAX_EMAIL_LENGTH)
    return {
      ok: false,
      status: 400,
      code: "INVALID_REQUEST",
      message: "Enter your email and password.",
    };
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normal));
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return { ok: true, subject: `email:${hex}` };
}

function tooMany(limited: Awaited<ReturnType<typeof checkRateLimit>>): Response {
  return Response.json(
    { code: "RATE_LIMITED", message: "Too many attempts. Wait a minute and try again." },
    {
      status: 429,
      headers: { ...rateLimitHeaders(limited), "Retry-After": String(limited.retryAfterSeconds) },
    },
  );
}

export async function handleAuthRequest(
  req: Request,
  handler: (req: Request) => Promise<Response>,
  rateStore?: RateLimitStore,
): Promise<Response> {
  const kind = authRateKind(req);
  if (!kind) return handler(req);
  const limited = await checkRateLimit(req, kind, rateStore);
  if (!limited.allowed) return tooMany(limited);
  if (kind === "authSignIn") {
    const parsed = await signInEmailSubject(req);
    if (!parsed.ok)
      return Response.json(
        { code: parsed.code, message: parsed.message },
        { status: parsed.status },
      );
    const perEmail = await peekRateLimit(
      req,
      "authSignInEmail",
      rateStore,
      undefined,
      undefined,
      parsed.subject,
    );
    if (!perEmail.allowed) return tooMany(perEmail);
    const response = await handler(req);
    if (response.status === 401)
      await checkRateLimit(req, "authSignInEmail", rateStore, undefined, undefined, parsed.subject);
    return response;
  }
  return genericSignUpFailure(req, await handler(req));
}
