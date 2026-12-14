import http, { type IncomingMessage } from "node:http";
import https from "node:https";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import type { Readable, Transform } from "node:stream";
import { assertSafeUrl, createGuardedLookup, resolveGuard, SsrfError, type Guard } from "./ssrf";

export const SAFE_FETCH_TIMEOUT_MS = 8000;
export const SAFE_FETCH_MAX_BYTES = 2 * 1024 * 1024;
export const SAFE_FETCH_MAX_REDIRECTS = 3;

export type SafeFetchReason =
  | "blocked"
  | "timeout"
  | "too_large"
  | "too_many_redirects"
  | "bad_redirect"
  | "bad_content_type"
  | "http_error"
  | "network";

export class SafeFetchError extends Error {
  constructor(
    readonly reason: SafeFetchReason,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "SafeFetchError";
  }
}

export interface SafeFetchOptions {
  accept: "html" | "json";
  userAgent: string;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  guard?: Partial<Guard>;
}

export interface SafeFetchResult {
  url: string;
  status: number;
  contentType: string;
  body: string;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const HTML_TYPES = new Set(["text/html", "application/xhtml+xml"]);

function mimeOf(contentType: string): string {
  return (contentType.split(";")[0] ?? "").trim().toLowerCase();
}

function isJsonType(mime: string): boolean {
  return mime === "application/json" || mime === "text/json" || mime.endsWith("+json");
}

export function isAcceptedContentType(contentType: string, accept: "html" | "json"): boolean {
  const mime = mimeOf(contentType);
  if (isJsonType(mime)) return true;
  return accept === "html" && HTML_TYPES.has(mime);
}

function charsetOf(contentType: string): string {
  const m = /charset\s*=\s*"?([\w.:-]+)"?/i.exec(contentType);
  return m?.[1] ?? "utf-8";
}

function decode(bytes: Buffer, contentType: string): string {
  try {
    return new TextDecoder(charsetOf(contentType)).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

function decoderFor(encoding: string): (() => Transform) | null | "unsupported" {
  const e = encoding.trim().toLowerCase();
  if (e === "" || e === "identity") return null;
  if (e === "gzip" || e === "x-gzip") return createGunzip;
  if (e === "deflate") return createInflate;
  if (e === "br") return createBrotliDecompress;
  return "unsupported";
}

type Hop =
  | { kind: "redirect"; location: string }
  | { kind: "final"; status: number; contentType: string; body: string };

function toFailure(err: unknown, signal: AbortSignal): SafeFetchError {
  if (err instanceof SafeFetchError) return err;
  if (err instanceof SsrfError) return new SafeFetchError("blocked", err.message);
  if (signal.aborted) return new SafeFetchError("timeout", "The request took too long");
  const code = (err as NodeJS.ErrnoException | undefined)?.code;
  if (code === "SSRF_BLOCKED") return new SafeFetchError("blocked", "That address is not allowed");
  return new SafeFetchError("network", "Could not reach the site");
}

async function readBody(stream: AsyncIterable<Buffer | string>, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream) {
    const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
    total += buf.byteLength;
    if (total > maxBytes) throw new SafeFetchError("too_large", "The page is too large");
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

function openResponse(
  url: URL,
  opts: Required<Pick<SafeFetchOptions, "accept" | "userAgent">>,
  guard: Guard,
  signal: AbortSignal,
): Promise<{ res: IncomingMessage; abort: () => void }> {
  return new Promise((resolve, reject) => {
    const mod = url.protocol === "https:" ? https : http;
    const req = mod.request(
      url,
      {
        method: "GET",
        agent: false,
        signal,
        lookup: createGuardedLookup(guard) as never,
        headers: {
          "user-agent": opts.userAgent,
          accept:
            opts.accept === "json"
              ? "application/json"
              : "text/html,application/xhtml+xml,application/json;q=0.9",
          "accept-encoding": "gzip, deflate, br",
        },
      },
      (res) => resolve({ res, abort: () => req.destroy() }),
    );
    req.on("error", reject);
    req.end();
  });
}

async function hop(
  url: URL,
  opts: Required<Pick<SafeFetchOptions, "accept" | "userAgent">>,
  guard: Guard,
  signal: AbortSignal,
  maxBytes: number,
): Promise<Hop> {
  const { res, abort } = await openResponse(url, opts, guard, signal);
  try {
    const status = res.statusCode ?? 0;
    if (REDIRECT_STATUSES.has(status)) {
      const location = res.headers.location;
      res.resume();
      if (!location) throw new SafeFetchError("bad_redirect", "The redirect has no target");
      return { kind: "redirect", location };
    }
    if (status < 200 || status >= 300) {
      res.resume();
      throw new SafeFetchError("http_error", `The site answered with HTTP ${status}`, status);
    }
    const contentType = String(res.headers["content-type"] ?? "");
    if (!isAcceptedContentType(contentType, opts.accept))
      throw new SafeFetchError("bad_content_type", "The link does not point to a web page");
    const declared = Number(res.headers["content-length"]);
    if (Number.isFinite(declared) && declared > maxBytes)
      throw new SafeFetchError("too_large", "The page is too large");

    const decoder = decoderFor(String(res.headers["content-encoding"] ?? ""));
    if (decoder === "unsupported")
      throw new SafeFetchError("network", "The site sent an unsupported encoding");

    let raw = 0;
    res.on("data", (c: Buffer) => {
      raw += c.byteLength;
      if (raw > maxBytes) res.destroy(new SafeFetchError("too_large", "The page is too large"));
    });
    const source: Readable = decoder ? res.pipe(decoder()) : res;
    if (decoder) res.on("error", (e) => source.destroy(e));
    const bytes = await readBody(source, maxBytes);
    return { kind: "final", status, contentType, body: decode(bytes, contentType) };
  } finally {
    abort();
  }
}

export async function safeFetch(
  rawUrl: string,
  options: SafeFetchOptions,
): Promise<SafeFetchResult> {
  const guard = resolveGuard(options.guard);
  const maxBytes = options.maxBytes ?? SAFE_FETCH_MAX_BYTES;
  const maxRedirects = options.maxRedirects ?? SAFE_FETCH_MAX_REDIRECTS;
  const signal = AbortSignal.timeout(options.timeoutMs ?? SAFE_FETCH_TIMEOUT_MS);
  const opts = { accept: options.accept, userAgent: options.userAgent };
  try {
    let current = assertSafeUrl(rawUrl, guard);
    for (let redirects = 0; ; redirects++) {
      const result = await hop(current, opts, guard, signal, maxBytes);
      if (result.kind === "final") return { url: current.href, ...result };
      if (redirects >= maxRedirects)
        throw new SafeFetchError("too_many_redirects", "Too many redirects");
      let next: URL;
      try {
        next = new URL(result.location, current);
      } catch {
        throw new SafeFetchError("bad_redirect", "The redirect target is not a valid URL");
      }
      current = assertSafeUrl(next, guard);
    }
  } catch (err) {
    throw toFailure(err, signal);
  }
}
