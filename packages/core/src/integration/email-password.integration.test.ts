import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import { handleOAuthUserInfo } from "better-auth/oauth2";
import { getAuth, getSessionUser, resetAuth } from "../auth";
import { releaseSquattedEmail } from "../auth/squatted-email";
import { resetEnvCache } from "../env";
import { createUser, db, disconnect, resetDb } from "./helpers";

const saved = { ...process.env };
const ORIGIN = "http://localhost:3000";

function setEnv(over: Record<string, string | undefined>) {
  for (const [k, v] of Object.entries(over)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  resetEnvCache();
  resetAuth();
}

function call(path: string, body: unknown) {
  return getAuth().handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify(body),
    }),
  );
}

const signUp = (email: string, password = "correct horse", name = "Pat") =>
  call("/sign-up/email", { email, password, name });
const signIn = (email: string, password: string) => call("/sign-in/email", { email, password });

function cookieHeader(res: Response): Headers {
  const pairs = res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0]!)
    .filter((c) => c.includes("session_token"));
  return new Headers({ cookie: pairs.join("; ") });
}

beforeAll(() =>
  setEnv({
    ADMIN_EMAILS: "boss@example.com",
    GOOGLE_CLIENT_ID: undefined,
    GOOGLE_CLIENT_SECRET: undefined,
  }),
);
beforeEach(resetDb);
afterAll(async () => {
  process.env = saved;
  resetEnvCache();
  resetAuth();
  await disconnect();
});

describe("email and password sign-up", () => {
  it("creates a user and a credential account with a hashed password, then signs in", async () => {
    const res = await signUp("Pat@Example.com");
    expect(res.status).toBe(200);
    const user = await db().user.findUniqueOrThrow({ where: { email: "pat@example.com" } });
    expect(user).toMatchObject({ name: "Pat", role: "user", emailVerified: false });
    const account = await db().account.findFirstOrThrow({ where: { userId: user.id } });
    expect(account.providerId).toBe("credential");
    expect(account.password).toBeTruthy();
    expect(account.password).not.toContain("correct horse");
    const me = await getSessionUser(cookieHeader(res));
    expect(me).toMatchObject({ email: "pat@example.com", role: "user", image: null });
  });

  it("rejects passwords outside 8 to 128 characters", async () => {
    const short = await signUp("a@example.com", "short");
    expect(short.status).toBe(400);
    expect(((await short.json()) as { code: string }).code).toBe("PASSWORD_TOO_SHORT");
    const long = await signUp("b@example.com", "x".repeat(129));
    expect(long.status).toBe(400);
    expect(((await long.json()) as { code: string }).code).toBe("PASSWORD_TOO_LONG");
    expect((await signUp("c@example.com", "x".repeat(128))).status).toBe(200);
    expect(await db().user.count()).toBe(1);
  });

  it("rejects a malformed email", async () => {
    expect((await signUp("not-an-email")).status).toBe(400);
  });

  it("refuses a duplicate email without creating anything, and never changes the first password", async () => {
    await signUp("pat@example.com", "first password");
    const dup = await signUp("PAT@example.com", "second password");
    expect(dup.status).toBe(422);
    expect(await db().user.count()).toBe(1);
    expect(await db().account.count()).toBe(1);
    expect((await signIn("pat@example.com", "second password")).status).toBe(401);
    expect((await signIn("pat@example.com", "first password")).status).toBe(200);
  });

  it("refuses to sign up over an existing Google user", async () => {
    const google = await createUser("g@example.com");
    const res = await signUp("g@example.com", "attacker password");
    expect(res.status).toBe(422);
    expect(await db().account.count({ where: { userId: google.id } })).toBe(0);
    expect((await signIn("g@example.com", "attacker password")).status).toBe(401);
  });
});

describe("email and password sign-in", () => {
  it("signs in with the right password and sets a session", async () => {
    await signUp("pat@example.com");
    const res = await signIn("pat@example.com", "correct horse");
    expect(res.status).toBe(200);
    expect((await getSessionUser(cookieHeader(res)))?.email).toBe("pat@example.com");
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    await signUp("pat@example.com");
    const wrong = await signIn("pat@example.com", "wrong password");
    const unknown = await signIn("nobody@example.com", "wrong password");
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(await wrong.json()).toEqual(await unknown.json());
    expect(wrong.headers.getSetCookie().join()).not.toContain("session_token");
  });

  it("does not let a Google-only user sign in with a password", async () => {
    await createUser("g@example.com");
    expect((await signIn("g@example.com", "anything goes")).status).toBe(401);
  });
});

describe("admin safety", () => {
  it("makes an ADMIN_EMAILS address a normal user when signed up with a password", async () => {
    const res = await signUp("Boss@Example.com");
    expect(res.status).toBe(200);
    const user = await db().user.findUniqueOrThrow({ where: { email: "boss@example.com" } });
    expect(user.role).toBe("user");
    expect(user.emailVerified).toBe(false);
    const me = await getSessionUser(cookieHeader(res));
    expect(me?.role).toBe("user");
    const again = await signIn("boss@example.com", "correct horse");
    expect((await getSessionUser(cookieHeader(again)))?.role).toBe("user");
    expect((await db().user.findUniqueOrThrow({ where: { id: user.id } })).role).toBe("user");
  });

  it("ignores a role or emailVerified supplied by the client", async () => {
    const res = await call("/sign-up/email", {
      email: "evil@example.com",
      password: "correct horse",
      name: "Evil",
      role: "admin",
      emailVerified: true,
    });
    const user = await db().user.findUniqueOrThrow({ where: { email: "evil@example.com" } });
    expect(res.status).toBeLessThan(500);
    expect(user.role).toBe("user");
    expect(user.emailVerified).toBe(false);
  });
});

describe("Google linking safety", () => {
  function fakeIdToken(claims: Record<string, unknown>): string {
    const part = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
    return `${part({ alg: "none" })}.${part(claims)}.sig`;
  }

  async function googleSignIn(email: string, over: Record<string, unknown> = {}) {
    setEnv({ GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" });
    const context = await getAuth().$context;
    const provider = context.socialProviders.find((p) => p.id === "google")!;
    const info = await provider.getUserInfo({
      idToken: fakeIdToken({
        sub: "google-123",
        email,
        email_verified: true,
        name: "Real Owner",
        picture: "https://example.com/p.png",
        ...over,
      }),
    } as never);
    return handleOAuthUserInfo(
      { context } as never,
      {
        userInfo: {
          ...info!.user,
          id: "google-123",
          email: info!.user.email!,
          emailVerified: info!.user.emailVerified ?? false,
        },
        account: { providerId: "google", accountId: "google-123", accessToken: "t" },
        callbackURL: "/",
      } as never,
    );
  }

  afterAll(() => setEnv({ GOOGLE_CLIENT_ID: undefined, GOOGLE_CLIENT_SECRET: undefined }));

  it("pins the linking options", async () => {
    const context = await getAuth().$context;
    expect(context.options.account?.accountLinking).toMatchObject({
      enabled: true,
      requireLocalEmailVerified: true,
    });
  });

  it("lets Google win over a squatted email and signs the real owner in", async () => {
    const squat = await signUp("victim@example.com", "attacker knows this", "Mallory");
    const squatterHeaders = cookieHeader(squat);
    const squatted = await db().user.findUniqueOrThrow({ where: { email: "victim@example.com" } });
    await db().savedJob.create({
      data: {
        userId: squatted.id,
        titleSnapshot: "Keep me",
        companySnapshot: "Acme",
      },
    });
    expect(await getSessionUser(squatterHeaders)).not.toBeNull();

    const result = await googleSignIn("Victim@Example.com");
    expect(result.error).toBeNull();
    expect(result.data?.user.id).toBe(squatted.id);
    expect(result.data?.session.userId).toBe(squatted.id);

    const user = await db().user.findUniqueOrThrow({ where: { id: squatted.id } });
    expect(user).toMatchObject({ emailVerified: true, role: "user", name: "Real Owner" });
    const accounts = await db().account.findMany({ where: { userId: squatted.id } });
    expect(accounts.map((a) => a.providerId)).toEqual(["google"]);
    expect(await db().savedJob.count({ where: { userId: squatted.id } })).toBe(1);
  });

  it("kills the squatter's password and old session", async () => {
    const squat = await signUp("victim@example.com", "attacker knows this");
    const squatterHeaders = cookieHeader(squat);
    await googleSignIn("victim@example.com");
    expect((await signIn("victim@example.com", "attacker knows this")).status).toBe(401);
    expect(await getSessionUser(squatterHeaders)).toBeNull();
    const sessions = await db().session.findMany();
    expect(sessions).toHaveLength(1);
  });

  it("makes an ADMIN_EMAILS squat end with the Google user as admin and the squatter with nothing", async () => {
    const squat = await signUp("boss@example.com", "attacker knows this");
    const squatterHeaders = cookieHeader(squat);
    expect((await getSessionUser(squatterHeaders))?.role).toBe("user");
    const result = await googleSignIn("boss@example.com");
    expect(result.error).toBeNull();
    const user = await db().user.findUniqueOrThrow({ where: { email: "boss@example.com" } });
    expect(user.role).toBe("admin");
    expect(await getSessionUser(squatterHeaders)).toBeNull();
    expect((await signIn("boss@example.com", "attacker knows this")).status).toBe(401);
    const fresh = await db().session.findFirstOrThrow({ where: { userId: user.id } });
    expect(fresh.id).toBe(result.data?.session.id);
  });

  it("does nothing when Google does not vouch for the email", async () => {
    await signUp("victim@example.com", "attacker knows this");
    const result = await googleSignIn("victim@example.com", { email_verified: false });
    expect(result.data).toBeNull();
    expect((await signIn("victim@example.com", "attacker knows this")).status).toBe(200);
    const user = await db().user.findUniqueOrThrow({ where: { email: "victim@example.com" } });
    expect(user.emailVerified).toBe(false);
  });

  it("keeps the refusal for an unverified user who also has a non-credential account", async () => {
    const odd = await createUser("odd@example.com", { emailVerified: false });
    await db().account.create({
      data: { id: "a-1", accountId: "other-1", providerId: "github", userId: odd.id },
    });
    const result = await googleSignIn("odd@example.com");
    expect(result.error).toBe("account not linked");
    expect(
      (await db().account.findMany({ where: { userId: odd.id } })).map((a) => a.providerId),
    ).toEqual(["github"]);
  });

  it("leaves a verified password-free user and a brand new Google user working as before", async () => {
    const existing = await createUser("verified@example.com");
    const linked = await googleSignIn("verified@example.com");
    expect(linked.error).toBeNull();
    expect(linked.data?.user.id).toBe(existing.id);
    expect(await db().user.count()).toBe(1);

    await resetDb();
    const fresh = await googleSignIn("fresh@example.com");
    expect(fresh.error).toBeNull();
    expect(fresh.data?.user).toMatchObject({ email: "fresh@example.com", emailVerified: true });
  });

  it("does not touch a verified user's password when Google signs in", async () => {
    await signUp("both@example.com", "my password");
    await db().user.update({ where: { email: "both@example.com" }, data: { emailVerified: true } });
    const result = await googleSignIn("both@example.com");
    expect(result.error).toBeNull();
    expect((await signIn("both@example.com", "my password")).status).toBe(200);
  });
});

describe("password sign-in racing the release of a squatted email", () => {
  async function pauseAfterPasswordCheck() {
    const context = await getAuth().$context;
    const original = context.password.verify;
    let reached!: () => void;
    let resume!: () => void;
    const verified = new Promise<void>((r) => (reached = r));
    const gate = new Promise<void>((r) => (resume = r));
    context.password.verify = async (data) => {
      const ok = await original(data);
      reached();
      await gate;
      return ok;
    };
    return {
      verified,
      resume,
      restore: () => {
        context.password.verify = original;
      },
    };
  }

  it("leaves no session when the release lands between the password check and the session insert", async () => {
    await signUp("boss@example.com", "attacker knows this");
    const user = await db().user.findUniqueOrThrow({ where: { email: "boss@example.com" } });
    const pause = await pauseAfterPasswordCheck();
    try {
      const inFlight = signIn("boss@example.com", "attacker knows this");
      await pause.verified;
      expect(
        await releaseSquattedEmail(
          { email: "boss@example.com", email_verified: true, name: "Owner" },
          "boss@example.com",
        ),
      ).toBe(true);
      pause.resume();
      const res = await inFlight;
      expect(res.status).toBe(401);
      expect(res.headers.getSetCookie().join()).not.toContain("session_token");
    } finally {
      pause.restore();
    }
    expect(await db().session.count({ where: { userId: user.id } })).toBe(0);
    const after = await db().user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after).toMatchObject({ emailVerified: true, role: "admin" });
    expect((await signIn("boss@example.com", "attacker knows this")).status).toBe(401);
  });

  it("removes a session that slipped in after the release finished", async () => {
    await signUp("victim@example.com", "attacker knows this");
    const user = await db().user.findUniqueOrThrow({ where: { email: "victim@example.com" } });
    await releaseSquattedEmail({ email: "victim@example.com", email_verified: true }, undefined);
    const context = await getAuth().$context;
    const hooks = context.options.databaseHooks!.session!.create!;
    const row = async () =>
      db().session.create({
        data: {
          id: `s-${Math.random().toString(36).slice(2, 10)}`,
          token: `t-${Math.random().toString(36).slice(2, 20)}`,
          userId: user.id,
          expiresAt: new Date(Date.now() + 3_600_000),
        },
      });
    const late = await row();
    await hooks.after!(late as never, { path: "/sign-in/email" } as never);
    expect(await db().session.count({ where: { id: late.id } })).toBe(0);
    const google = await row();
    await hooks.after!(google as never, { path: "/callback/:id" } as never);
    expect(await db().session.count({ where: { id: google.id } })).toBe(1);
  });

  it("refuses an email sign-in session for a user with no credential, but not other session creation", async () => {
    const user = await createUser("nopw@example.com");
    const context = await getAuth().$context;
    expect(await context.internalAdapter.createSession(user.id, false)).toBeTruthy();
    const hooks = context.options.databaseHooks!.session!.create!;
    const base = { userId: user.id, token: "x", expiresAt: new Date() } as never;
    expect(await hooks.before!(base, { path: "/sign-in/email" } as never)).toBe(false);
    expect(await hooks.before!(base, { path: "/callback/:id" } as never)).not.toBe(false);
    expect(await hooks.before!(base, undefined as never)).not.toBe(false);
  });

  it("still signs a normal password user in, and the session survives the after-hook", async () => {
    await signUp("pat@example.com");
    const res = await signIn("pat@example.com", "correct horse");
    expect(res.status).toBe(200);
    expect((await getSessionUser(cookieHeader(res)))?.email).toBe("pat@example.com");
    expect(await db().session.count()).toBe(2);
  });

  it("serialises two releases on the user row", async () => {
    await signUp("victim@example.com", "attacker knows this");
    const claims = { email: "victim@example.com", email_verified: true };
    const results = await Promise.all([
      releaseSquattedEmail(claims, undefined),
      releaseSquattedEmail(claims, undefined),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });
});

describe("Google id tokens", () => {
  it("rejects an unsigned id token on /sign-in/social, so no forged claims reach the profile mapper", async () => {
    setEnv({ GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" });
    await signUp("victim@example.com", "attacker knows this");
    const part = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const forged = `${part({ alg: "none" })}.${part({
      sub: "x",
      email: "victim@example.com",
      email_verified: true,
    })}.`;
    const res = await call("/sign-in/social", {
      provider: "google",
      idToken: { token: forged },
    });
    expect(res.status).toBe(401);
    const user = await db().user.findUniqueOrThrow({ where: { email: "victim@example.com" } });
    expect(user.emailVerified).toBe(false);
    expect(await db().account.count({ where: { userId: user.id, providerId: "credential" } })).toBe(
      1,
    );
    expect((await signIn("victim@example.com", "attacker knows this")).status).toBe(200);
    setEnv({ GOOGLE_CLIENT_ID: undefined, GOOGLE_CLIENT_SECRET: undefined });
  });
});
