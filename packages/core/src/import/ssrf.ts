import { promises as dns, type LookupAddress } from "node:dns";
import { isIPv6 } from "node:net";

export type SsrfReason =
  "bad_protocol" | "bad_port" | "credentials" | "bad_host" | "blocked_host" | "blocked_address";

export class SsrfError extends Error {
  readonly code = "SSRF_BLOCKED";
  constructor(
    readonly reason: SsrfReason,
    message: string,
  ) {
    super(message);
    this.name = "SsrfError";
  }
}

const V4_BLOCKED: readonly (readonly [number, number])[] = [
  [0x00000000, 8],
  [0x0a000000, 8],
  [0x64400000, 10],
  [0x7f000000, 8],
  [0xa9fe0000, 16],
  [0xac100000, 12],
  [0xc0000000, 24],
  [0xc0000200, 24],
  [0xc0586300, 24],
  [0xc0a80000, 16],
  [0xc6120000, 15],
  [0xc6336400, 24],
  [0xcb007100, 24],
  [0xe0000000, 4],
  [0xf0000000, 4],
];

function inRange(value: number, base: number, prefix: number): boolean {
  const size = 2 ** (32 - prefix);
  return value >= base && value < base + size;
}

function parseIpv4Part(part: string): number | null {
  if (part === "") return null;
  let radix = 10;
  let digits = part;
  if (/^0x/i.test(part)) {
    radix = 16;
    digits = part.slice(2);
    if (digits === "") return 0;
  } else if (part.length > 1 && part.startsWith("0")) {
    radix = 8;
    digits = part.slice(1);
  }
  const valid = radix === 16 ? /^[0-9a-f]+$/i : radix === 8 ? /^[0-7]+$/ : /^[0-9]+$/;
  if (!valid.test(digits)) return null;
  const n = parseInt(digits, radix);
  return Number.isSafeInteger(n) ? n : null;
}

export function parseIpv4(input: string): number | null {
  const parts = input.split(".");
  if (parts.length === 0 || parts.length > 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    const n = parseIpv4Part(part);
    if (n === null) return null;
    nums.push(n);
  }
  const last = nums[nums.length - 1]!;
  const head = nums.slice(0, -1);
  if (head.some((n) => n > 255)) return null;
  const tailBytes = 4 - head.length;
  if (last >= 2 ** (8 * tailBytes)) return null;
  let value = last;
  head.forEach((n, i) => {
    value += n * 2 ** (8 * (3 - i));
  });
  return value;
}

export function isPublicIpv4(value: number): boolean {
  return !V4_BLOCKED.some(([base, prefix]) => inRange(value, base, prefix));
}

export function parseIpv6(input: string): number[] | null {
  const text = input.replace(/^\[|\]$/g, "");
  if (text.includes("%") || !isIPv6(text)) return null;
  let work = text;
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(work);
  if (dotted) {
    const v4 = parseIpv4(dotted[1]!);
    if (v4 === null) return null;
    const hi = ((v4 >>> 16) & 0xffff).toString(16);
    const lo = (v4 & 0xffff).toString(16);
    work = `${work.slice(0, -dotted[1]!.length)}${hi}:${lo}`;
  }
  const halves = work.split("::");
  if (halves.length > 2) return null;
  const toGroups = (s: string) => (s === "" ? [] : s.split(":"));
  const head = toGroups(halves[0]!);
  const tail = halves.length === 2 ? toGroups(halves[1]!) : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const all = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill("0"), ...tail];
  const groups = all.map((g) => (/^[0-9a-f]{1,4}$/i.test(g) ? parseInt(g, 16) : NaN));
  return groups.length === 8 && groups.every((g) => Number.isInteger(g)) ? groups : null;
}

function v4FromGroups(hi: number, lo: number): number {
  return hi * 65536 + lo;
}

export function isPublicIpv6(groups: number[]): boolean {
  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff)
    return isPublicIpv4(v4FromGroups(g6, g7));
  if (g0 === 0x64 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0)
    return isPublicIpv4(v4FromGroups(g6, g7));
  if (g0 < 0x2000 || g0 > 0x3fff) return false;
  if (g0 === 0x2001 && (g1 <= 0x01ff || g1 === 0x0db8)) return false;
  if (g0 === 0x2002) return false;
  if (g0 === 0x3fff && g1 <= 0x0fff) return false;
  return true;
}

export function isPublicAddress(address: string): boolean {
  const trimmed = address.trim();
  if (trimmed === "") return false;
  const v6 = parseIpv6(trimmed);
  if (v6) return isPublicIpv6(v6);
  if (trimmed.includes(":")) return false;
  const v4 = parseIpv4(trimmed);
  return v4 !== null && isPublicIpv4(v4);
}

export function isIpLiteral(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, "");
  if (h.includes(":")) return true;
  return parseIpv4(h) !== null;
}

const LOCAL_NAME = /(^|\.)(localhost|local|internal|localdomain|lan|home\.arpa)$/i;

export function isLocalHostname(host: string): boolean {
  return LOCAL_NAME.test(host.replace(/\.$/, ""));
}

export const DEFAULT_ALLOWED_PORTS: readonly number[] = [80, 443];

export type Resolver = (hostname: string) => Promise<LookupAddress[]>;

export interface Guard {
  allowedPorts: readonly number[];
  resolve: Resolver;
  isAllowedAddress: (address: string) => boolean;
}

export const defaultResolver: Resolver = (hostname) =>
  dns.lookup(hostname, { all: true, verbatim: true });

export function resolveGuard(overrides: Partial<Guard> = {}): Guard {
  return {
    allowedPorts: overrides.allowedPorts ?? DEFAULT_ALLOWED_PORTS,
    resolve: overrides.resolve ?? defaultResolver,
    isAllowedAddress: overrides.isAllowedAddress ?? isPublicAddress,
  };
}

export function assertSafeUrl(input: string | URL, guard: Guard = resolveGuard()): URL {
  let url: URL;
  try {
    url = typeof input === "string" ? new URL(input) : new URL(input.href);
  } catch {
    throw new SsrfError("bad_host", "Not a valid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:")
    throw new SsrfError("bad_protocol", "Only http and https URLs are allowed");
  if (url.username !== "" || url.password !== "")
    throw new SsrfError("credentials", "URLs with credentials are not allowed");
  if (url.hostname === "") throw new SsrfError("bad_host", "The URL has no host");
  if (url.port !== "" && !guard.allowedPorts.includes(Number(url.port)))
    throw new SsrfError("bad_port", "Only the default web ports are allowed");
  if (isIpLiteral(url.hostname)) {
    const literal = url.hostname.replace(/^\[|\]$/g, "");
    if (!guard.isAllowedAddress(literal))
      throw new SsrfError("blocked_address", "That address is not allowed");
  } else if (isLocalHostname(url.hostname)) {
    throw new SsrfError("blocked_host", "That host name is not allowed");
  }
  return url;
}

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address?: string | LookupAddress[],
  family?: number,
) => void;

export function createGuardedLookup(guard: Guard) {
  return (
    hostname: string,
    options: { all?: boolean; family?: number | string } | number | undefined,
    callback: LookupCallback,
  ): void => {
    const opts = typeof options === "object" && options !== null ? options : {};
    const family = Number(typeof options === "number" ? options : (opts.family ?? 0));
    guard.resolve(hostname).then(
      (found) => {
        if (found.some((a) => !guard.isAllowedAddress(a.address))) {
          callback(new SsrfError("blocked_address", "That address is not allowed"));
          return;
        }
        const usable =
          family === 4 || family === 6 ? found.filter((a) => a.family === family) : found;
        if (usable.length === 0) {
          const err: NodeJS.ErrnoException = new Error(`No address found for ${hostname}`);
          err.code = "ENOTFOUND";
          callback(err);
          return;
        }
        if (opts.all) callback(null, usable);
        else callback(null, usable[0]!.address, usable[0]!.family);
      },
      (err: NodeJS.ErrnoException) => callback(err),
    );
  };
}
