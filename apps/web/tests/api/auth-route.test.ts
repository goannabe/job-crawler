import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { authErrorMessage } from "@/lib/auth-form";
import {
  authRateKind,
  handleAuthRequest,
  MAX_BODY_BYTES,
  normalisePath,
  signInEmailSubject,
  genericSignUpFailure,
  SIGN_UP_FAILED_MESSAGE,
} from "@/lib/api/auth-route";
import {
  MemoryRateLimitStore,
  RATE_LIMITS,
  setFallbackStore,
  setRateLimitStore,
} from "@/lib/api/rate-limit";

const post = (path: string, ip = "1.1.1.1") =>
  new Request(`http://localhost:3000${path}`, {
    method: "POST",
    headers: { "x-forwarded-for": ip, "content-type": "application/json" },
    body: JSON.stringify({ email: `u${Math.random().toString(36).slice(2)}@example.com` }),
  });

afterEach(() => {
  setRateLimitStore(undefined);
  setFallbackStore(undefined);
});

describe("authRateKind", () => {
  it("limits only the email sign-in and sign-up posts", () => {
    expect(authRateKind(post("/api/auth/sign-in/email"))).toBe("authSignIn");
    expect(authRateKind(post("/api/auth/sign-up/email"))).toBe("authSignUp");
    expect(authRateKind(post("/api/auth/sign-in/social"))).toBeNull();
    expect(authRateKind(post("/api/auth/get-session"))).toBeNull();
    expect(authRateKind(new Request("http://localhost:3000/api/auth/sign-in/email"))).toBeNull();
  });
});

describe("authRateKind path variants", () => {
  it.each([
    "/api/auth/sign-in/email/",
    "/api/auth/sign-in/email//",
    "/api/auth/Sign-In/Email",
    "/api/auth/SIGN-IN/EMAIL/",
    "/api/auth/sign-in/%65mail",
    "/api/auth/sign%2Din/email",
    "/api/auth/sign-in/%2565mail",
    "/api/auth//sign-in/email",
    "/api/auth/./sign-in/email",
    "/api/auth/x/../sign-in/email",
  ])("treats %s as the sign-in endpoint", (path) => {
    expect(authRateKind(post(path))).toBe("authSignIn");
  });

  it("treats variants of sign-up the same way", () => {
    expect(authRateKind(post("/api/auth/sign-up/email/"))).toBe("authSignUp");
    expect(authRateKind(post("/api/auth/Sign-Up/%45mail"))).toBe("authSignUp");
  });

  it("leaves other paths and a broken escape alone", () => {
    expect(authRateKind(post("/api/auth/sign-in/email-other"))).toBeNull();
    expect(authRateKind(post("/api/auth/sign-in"))).toBeNull();
    expect(normalisePath("/api/auth/%E0%A4%A")).toBe("/api/auth/%e0%a4%a");
  });
});

describe("per-email sign-in limit", () => {
  const login = (email: unknown, ip: string, extra: RequestInit = {}) =>
    new Request("http://localhost:3000/api/auth/sign-in/email", {
      method: "POST",
      headers: { "x-forwarded-for": ip, "content-type": "application/json" },
      body: JSON.stringify({ email, password: "pw" }),
      ...extra,
    });

  it("blocks one email across many IPs, ignoring case and spaces", async () => {
    const store = new MemoryRateLimitStore();
    const handler = jest.fn(async () => Response.json({ code: "INVALID" }, { status: 401 }));
    const { limit } = RATE_LIMITS.authSignInEmail;
    for (let i = 0; i < limit; i++) {
      const email = i % 2 ? " Victim@Example.com " : "victim@example.com";
      expect((await handleAuthRequest(login(email, `10.0.0.${i}`), handler, store)).status).toBe(
        401,
      );
    }
    const blocked = await handleAuthRequest(
      login("VICTIM@example.com", "10.0.1.1"),
      handler,
      store,
    );
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(
      (await handleAuthRequest(login("other@example.com", "10.0.1.1"), handler, store)).status,
    ).toBe(401);
  });

  it("counts only failed attempts, so successes never lock an email", async () => {
    const store = new MemoryRateLimitStore();
    const ok = jest.fn(async () => Response.json({ ok: true }));
    const { limit } = RATE_LIMITS.authSignInEmail;
    for (let i = 0; i < limit * 3; i++)
      expect(
        (await handleAuthRequest(login("a@example.com", `10.1.${i}.1`), ok, store)).status,
      ).toBe(200);
  });

  it("locks an email after the failure cap, even for the right password", async () => {
    const store = new MemoryRateLimitStore();
    const fail = jest.fn(async () => Response.json({ code: "INVALID" }, { status: 401 }));
    const ok = jest.fn(async () => Response.json({ ok: true }));
    const { limit } = RATE_LIMITS.authSignInEmail;
    for (let i = 0; i < limit; i++)
      await handleAuthRequest(login("a@example.com", `10.2.0.${i}`), fail, store);
    const locked = await handleAuthRequest(login("a@example.com", "10.2.9.9"), ok, store);
    expect(locked.status).toBe(429);
    expect(ok).not.toHaveBeenCalled();
  });

  it("still accepts the right password after one failure fewer than the cap", async () => {
    const store = new MemoryRateLimitStore();
    const fail = jest.fn(async () => Response.json({ code: "INVALID" }, { status: 401 }));
    const ok = jest.fn(async () => Response.json({ ok: true }));
    const { limit } = RATE_LIMITS.authSignInEmail;
    for (let i = 0; i < limit - 1; i++)
      await handleAuthRequest(login("a@example.com", `10.3.0.${i}`), fail, store);
    expect((await handleAuthRequest(login("a@example.com", "10.3.9.9"), ok, store)).status).toBe(
      200,
    );
  });

  it("does not count other error statuses as failed attempts", async () => {
    const store = new MemoryRateLimitStore();
    const broken = jest.fn(async () => Response.json({}, { status: 500 }));
    const { limit } = RATE_LIMITS.authSignInEmail;
    for (let i = 0; i < limit + 2; i++)
      expect(
        (await handleAuthRequest(login("a@example.com", `10.4.0.${i}`), broken, store)).status,
      ).toBe(500);
  });

  it("uses a longer window than the per-IP limit", () => {
    expect(RATE_LIMITS.authSignInEmail.windowMs).toBeGreaterThan(RATE_LIMITS.authSignIn.windowMs);
  });

  it("still gives Better Auth the untouched body", async () => {
    const store = new MemoryRateLimitStore();
    let seen: unknown;
    await handleAuthRequest(
      login("a@example.com", "9.9.9.9"),
      async (r) => {
        seen = await r.json();
        return Response.json({ ok: true });
      },
      store,
    );
    expect(seen).toEqual({ email: "a@example.com", password: "pw" });
  });

  it("fails closed on an oversized, non-JSON or email-less body, before Better Auth sees it", async () => {
    const make = (body: string | undefined, headers: Record<string, string> = {}) =>
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: { "x-forwarded-for": "1.1.1.1", "content-type": "application/json", ...headers },
        body,
      });
    const cases: [string | undefined, number][] = [
      [undefined, 400],
      ["{not json", 400],
      ["null", 400],
      [JSON.stringify({ email: 42 }), 400],
      [JSON.stringify({ email: "", password: "x" }), 400],
      [JSON.stringify({ password: "x" }), 400],
      [JSON.stringify({ email: "a@b.co", pad: "x".repeat(5000) }), 413],
      ["x".repeat(MAX_BODY_BYTES + 1), 413],
    ];
    for (const [body, status] of cases) {
      const handler = jest.fn(async () => Response.json({}));
      const res = await handleAuthRequest(make(body), handler, new MemoryRateLimitStore());
      expect([body?.slice(0, 20), res.status]).toEqual([body?.slice(0, 20), status]);
      expect(handler).not.toHaveBeenCalled();
      expect(await res.json()).toEqual({
        code: expect.any(String),
        message: expect.any(String),
      });
    }
    const declared = await handleAuthRequest(
      make("{}", { "content-length": String(MAX_BODY_BYTES + 1) }),
      async () => Response.json({}),
      new MemoryRateLimitStore(),
    );
    expect(declared.status).toBe(413);
  });

  it("is generous enough for the largest real sign-in body", async () => {
    const real = JSON.stringify({
      email: `${"a".repeat(64)}@${"b".repeat(180)}.com`,
      password: "é".repeat(128),
      callbackURL: `/tracker?${"q=1&".repeat(100)}`,
      rememberMe: true,
    });
    expect(new TextEncoder().encode(real).byteLength).toBeLessThan(MAX_BODY_BYTES);
    const res = await handleAuthRequest(
      new Request("http://localhost:3000/api/auth/sign-in/email", { method: "POST", body: real }),
      async () => Response.json({ ok: true }),
      new MemoryRateLimitStore(),
    );
    expect(res.status).toBe(200);
  });

  it("reports the failure shape the form understands", async () => {
    const res = await handleAuthRequest(
      new Request("http://localhost:3000/api/auth/sign-in/email", { method: "POST", body: "{" }),
      async () => Response.json({}),
      new MemoryRateLimitStore(),
    );
    expect(authErrorMessage("signin", { status: res.status })).toBe(
      "Could not sign in. Try again.",
    );
  });

  it("does not store the email itself in the limiter key", async () => {
    const parsed = await signInEmailSubject(login("secret@example.com", "1.1.1.1"));
    expect(parsed.ok && parsed.subject).toMatch(/^email:[0-9a-f]{64}$/);
  });
});

describe("handleAuthRequest rate limiting", () => {
  it("returns 429 with Retry-After after the sign-in limit, per IP", async () => {
    const store = new MemoryRateLimitStore();
    const handler = jest.fn(async () => Response.json({ ok: true }));
    const { limit } = RATE_LIMITS.authSignIn;
    for (let i = 0; i < limit; i++)
      expect(
        (await handleAuthRequest(post("/api/auth/sign-in/email"), handler, store)).status,
      ).toBe(200);
    const blocked = await handleAuthRequest(post("/api/auth/sign-in/email"), handler, store);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await blocked.json()).toMatchObject({ code: "RATE_LIMITED" });
    expect(handler).toHaveBeenCalledTimes(limit);
    expect(
      (await handleAuthRequest(post("/api/auth/sign-in/email", "2.2.2.2"), handler, store)).status,
    ).toBe(200);
  });

  it("limits sign-up separately and more tightly", async () => {
    const store = new MemoryRateLimitStore();
    const handler = async () => Response.json({ ok: true });
    const { limit } = RATE_LIMITS.authSignUp;
    expect(limit).toBeLessThanOrEqual(RATE_LIMITS.authSignIn.limit);
    for (let i = 0; i < limit; i++)
      await handleAuthRequest(post("/api/auth/sign-up/email"), handler, store);
    expect((await handleAuthRequest(post("/api/auth/sign-up/email"), handler, store)).status).toBe(
      429,
    );
    expect((await handleAuthRequest(post("/api/auth/sign-in/email"), handler, store)).status).toBe(
      200,
    );
  });

  it("counts through the shared store, so another instance sees the same count", async () => {
    const shared = new MemoryRateLimitStore();
    const handler = async () => Response.json({ ok: true });
    for (let i = 0; i < RATE_LIMITS.authSignIn.limit; i++)
      await handleAuthRequest(post("/api/auth/sign-in/email"), handler, shared);
    const otherInstance = await handleAuthRequest(post("/api/auth/sign-in/email"), handler, shared);
    expect(otherInstance.status).toBe(429);
  });

  it("passes other auth calls through without touching the store", async () => {
    const store = {
      hit: jest.fn(async () => ({ count: 1, resetAtMs: Date.now() + 1000 })),
      peek: jest.fn(async () => null),
    };
    const res = await handleAuthRequest(
      post("/api/auth/sign-in/social"),
      async () => new Response("ok"),
      store,
    );
    expect(res.status).toBe(200);
    expect(store.hit).not.toHaveBeenCalled();
  });
});

describe("genericSignUpFailure", () => {
  const dup = () =>
    Response.json(
      {
        code: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL",
        message: "User already exists. Use another email.",
      },
      { status: 422 },
    );

  it("replaces the duplicate-email error with a generic one", async () => {
    const res = await genericSignUpFailure(post("/api/auth/sign-up/email"), dup());
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ code: "SIGN_UP_FAILED", message: SIGN_UP_FAILED_MESSAGE });
  });

  it("leaves other responses alone", async () => {
    const other = Response.json({ code: "PASSWORD_TOO_SHORT" }, { status: 400 });
    expect(await genericSignUpFailure(post("/api/auth/sign-up/email"), other)).toBe(other);
    const signIn = dup();
    expect(await genericSignUpFailure(post("/api/auth/sign-in/email"), signIn)).toBe(signIn);
    const ok = Response.json({ token: "t" });
    expect(await genericSignUpFailure(post("/api/auth/sign-up/email"), ok)).toBe(ok);
  });
});

describe("the auth route is wired through handleAuthRequest", () => {
  it("rate limits sign-in through the real route handler", async () => {
    jest.resetModules();
    const upstream = jest.fn(async (_r: Request) => Response.json({ ok: true }));
    jest.doMock("@ujc/core/auth", () => ({ getAuth: () => ({ handler: upstream }) }));
    const limiter = await import("@/lib/api/rate-limit");
    limiter.setRateLimitStore(new limiter.MemoryRateLimitStore());
    const route = await import("../../app/api/auth/[...all]/route");
    const { limit } = limiter.RATE_LIMITS.authSignIn;
    for (let i = 0; i < limit; i++)
      expect((await route.POST(post("/api/auth/sign-in/email", "5.5.5.5"))).status).toBe(200);
    expect((await route.POST(post("/api/auth/sign-in/email", "5.5.5.5"))).status).toBe(429);
    expect(upstream).toHaveBeenCalledTimes(limit);
    expect(
      (await route.GET(new Request("http://localhost:3000/api/auth/get-session"))).status,
    ).toBe(200);
    jest.dontMock("@ujc/core/auth");
  });

  it("answers 503 when the auth instance cannot be built", async () => {
    jest.resetModules();
    jest.doMock("@ujc/core/auth", () => ({
      getAuth: () => {
        throw new Error("no secret");
      },
    }));
    const route = await import("../../app/api/auth/[...all]/route");
    expect((await route.POST(post("/api/auth/sign-in/email"))).status).toBe(503);
    jest.dontMock("@ujc/core/auth");
  });
});
