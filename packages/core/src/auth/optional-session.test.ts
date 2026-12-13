import { afterEach, describe, expect, it, jest } from "@jest/globals";

afterEach(() => {
  jest.restoreAllMocks();
  jest.resetModules();
  jest.dontMock("./index");
});

describe("getOptionalSessionUser", () => {
  it("answers null for anonymous requests without creating the auth instance or logging", async () => {
    const error = jest.spyOn(console, "error").mockImplementation(() => {});
    const { getOptionalSessionUser, resetAuth } = await import("./index");
    resetAuth();
    for (const headers of [
      new Headers(),
      new Headers({ cookie: "theme=dark; other=1" }),
      new Headers({ cookie: "better-auth.other=x" }),
    ])
      expect(await getOptionalSessionUser(headers)).toBeNull();
    expect((globalThis as { __ujcAuth?: unknown }).__ujcAuth).toBeUndefined();
    expect(error).not.toHaveBeenCalled();
  });

  it("looks the session up only when a session cookie is present", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    const { getOptionalSessionUser, resetAuth } = await import("./index");
    const getSession = jest.fn(async () => null);
    resetAuth();
    (globalThis as { __ujcAuth?: unknown }).__ujcAuth = { api: { getSession } };
    await getOptionalSessionUser(new Headers());
    expect(getSession).not.toHaveBeenCalled();
    await getOptionalSessionUser(new Headers({ cookie: "better-auth.session_token=abc.def" }));
    await getOptionalSessionUser(
      new Headers({ cookie: "__Secure-better-auth.session_token=abc.def" }),
    );
    expect(getSession).toHaveBeenCalledTimes(2);
    resetAuth();
  });

  it("treats a failing session lookup as public instead of throwing", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    const { getOptionalSessionUser, resetAuth } = await import("./index");
    resetAuth();
    (globalThis as { __ujcAuth?: unknown }).__ujcAuth = {
      api: {
        getSession: async () => {
          throw new Error("db down");
        },
      },
    };
    await expect(
      getOptionalSessionUser(new Headers({ cookie: "better-auth.session_token=abc.def" })),
    ).resolves.toBeNull();
    resetAuth();
  });
});
