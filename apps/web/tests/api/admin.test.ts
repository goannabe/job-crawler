import { describe, expect, it } from "@jest/globals";
import { checkAdminToken, tokensMatch } from "@/lib/api/admin";
import { ApiError } from "@/lib/api/http";

const SECRET = "s3cret-token-value";
const withAuth = (value?: string) =>
  new Request("http://localhost/", { headers: value ? { authorization: value } : {} });

function failure(fn: () => void): ApiError {
  try {
    fn();
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("expected checkAdminToken to throw");
}

describe("tokensMatch", () => {
  it("compares in constant time without length leaks", () => {
    expect(tokensMatch(SECRET, SECRET)).toBe(true);
    expect(tokensMatch("short", SECRET)).toBe(false);
    expect(tokensMatch(`${SECRET}x`, SECRET)).toBe(false);
    expect(tokensMatch("", SECRET)).toBe(false);
  });
});

describe("checkAdminToken", () => {
  it("passes with the right bearer token", () => {
    expect(() => checkAdminToken(withAuth(`Bearer ${SECRET}`), SECRET)).not.toThrow();
    expect(() => checkAdminToken(withAuth(`bearer   ${SECRET}`), SECRET)).not.toThrow();
  });

  it("returns 401 for a missing, malformed or wrong token", () => {
    for (const header of [undefined, "Bearer wrong", SECRET, "Basic abc", "Bearer "]) {
      const err = failure(() => checkAdminToken(withAuth(header), SECRET));
      expect(err.status).toBe(401);
      expect(err.code).toBe("unauthorized");
    }
  });

  it("refuses everything when ADMIN_API_TOKEN is not configured", () => {
    for (const header of [undefined, "Bearer ", `Bearer ${SECRET}`, "Bearer undefined"]) {
      const err = failure(() => checkAdminToken(withAuth(header), undefined));
      expect(err.status).toBe(403);
      expect(err.code).toBe("admin_disabled");
    }
    expect(failure(() => checkAdminToken(withAuth(`Bearer ${SECRET}`), "")).status).toBe(403);
  });
});
