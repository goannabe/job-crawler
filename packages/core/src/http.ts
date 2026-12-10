import robotsParser from "robots-parser";
import { APP_CONFIG } from "./config";
import { LocalThrottle, type HostThrottle } from "./throttle";

type Robot = ReturnType<typeof robotsParser>;

export class RobotsDisallowedError extends Error {
  constructor(public readonly url: string) {
    super(`robots.txt disallows ${url}`);
    this.name = "RobotsDisallowedError";
  }
}

export class HttpError extends Error {
  constructor(
    public readonly url: string,
    public readonly status: number,
    body: string,
  ) {
    super(`HTTP ${status} for ${url}${body ? `: ${body.slice(0, 200)}` : ""}`);
    this.name = "HttpError";
  }
}

export interface PoliteHttpOptions {
  userAgent: string;
  minDelayMs: number;
  maxRetries?: number;
  timeoutMs?: number;
  throttle?: HostThrottle;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class PoliteHttp {
  private readonly limiter: HostThrottle;
  private robots = new Map<string, Promise<Robot | null>>();

  constructor(private readonly opts: PoliteHttpOptions) {
    this.limiter = opts.throttle ?? new LocalThrottle();
  }

  async getJson<T>(
    url: string,
    init: { headers?: Record<string, string>; checkRobots?: boolean } = {},
  ): Promise<T> {
    const res = await this.request(url, { ...init, accept: "application/json" });
    return (await res.json()) as T;
  }

  async getText(
    url: string,
    init: { headers?: Record<string, string>; checkRobots?: boolean } = {},
  ): Promise<string> {
    const res = await this.request(url, {
      ...init,
      accept: "text/html,application/xhtml+xml,*/*;q=0.8",
    });
    return res.text();
  }

  async isAllowed(url: string): Promise<boolean> {
    const { origin } = new URL(url);
    let robot = this.robots.get(origin);
    if (!robot) {
      robot = this.fetchRobots(origin);
      this.robots.set(origin, robot);
    }
    const r = await robot;
    return r ? (r.isAllowed(url, this.opts.userAgent) ?? true) : true;
  }

  private async fetchRobots(origin: string): Promise<Robot | null> {
    const robotsUrl = `${origin}/robots.txt`;
    try {
      await this.throttle(new URL(origin).host);
      const res = await fetch(robotsUrl, {
        headers: { "user-agent": this.opts.userAgent },
        signal: AbortSignal.timeout(this.opts.timeoutMs ?? APP_CONFIG.http.timeoutMs),
      });
      if (!res.ok) return null;
      return robotsParser(robotsUrl, await res.text());
    } catch {
      return null;
    }
  }

  private async throttle(host: string): Promise<void> {
    await this.limiter.acquire(host, this.opts.minDelayMs);
  }

  private async request(
    url: string,
    init: { headers?: Record<string, string>; checkRobots?: boolean; accept: string },
  ): Promise<Response> {
    if (init.checkRobots && !(await this.isAllowed(url))) throw new RobotsDisallowedError(url);

    const host = new URL(url).host;
    const maxRetries = this.opts.maxRetries ?? APP_CONFIG.http.maxRetries;
    for (let attempt = 0; ; attempt++) {
      await this.throttle(host);
      let res: Response;
      try {
        res = await fetch(url, {
          headers: { "user-agent": this.opts.userAgent, accept: init.accept, ...init.headers },
          signal: AbortSignal.timeout(this.opts.timeoutMs ?? APP_CONFIG.http.timeoutMs),
          redirect: "follow",
        });
      } catch (err) {
        if (attempt >= maxRetries) throw err;
        await sleep(backoff(attempt));
        continue;
      }
      if (res.ok) return res;

      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt >= maxRetries) {
        throw new HttpError(url, res.status, await res.text().catch(() => ""));
      }
      const retryAfter = Number(res.headers.get("retry-after"));
      await res.body?.cancel();
      await sleep(
        Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : backoff(attempt),
      );
    }
  }
}

function backoff(attempt: number): number {
  return (
    Math.min(APP_CONFIG.http.maxBackoffMs, 1000 * 2 ** attempt) + Math.floor(Math.random() * 250)
  );
}
