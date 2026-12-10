import { describe, expect, it } from "@jest/globals";
import { parseAdminEmails, resolveRole } from "./roles";

describe("parseAdminEmails", () => {
  it("splits on commas, trims and lowercases", () => {
    expect([...parseAdminEmails(" Ada@Example.com , ,bob@example.com ")]).toEqual([
      "ada@example.com",
      "bob@example.com",
    ]);
  });

  it("is empty for blank or missing values", () => {
    expect(parseAdminEmails("").size).toBe(0);
    expect(parseAdminEmails(undefined).size).toBe(0);
    expect(parseAdminEmails(" , ").size).toBe(0);
  });
});

describe("resolveRole", () => {
  const verified = { email: "Ada@Example.com", emailVerified: true };

  it("makes a verified listed email an admin, ignoring case and spaces", () => {
    expect(resolveRole(verified, "ada@example.com")).toBe("admin");
    expect(
      resolveRole({ email: "  ADA@example.com ", emailVerified: true }, " Ada@Example.com "),
    ).toBe("admin");
  });

  it("keeps everyone else a user", () => {
    expect(resolveRole({ email: "bob@example.com", emailVerified: true }, "ada@example.com")).toBe(
      "user",
    );
    expect(resolveRole(verified, "")).toBe("user");
    expect(resolveRole(verified, undefined)).toBe("user");
  });

  it("never grants admin to an unverified email", () => {
    expect(resolveRole({ email: "ada@example.com", emailVerified: false }, "ada@example.com")).toBe(
      "user",
    );
    expect(resolveRole({ email: "ada@example.com" }, "ada@example.com")).toBe("user");
    expect(resolveRole({ email: null, emailVerified: true }, "ada@example.com")).toBe("user");
  });

  it("does not match on a substring or a domain", () => {
    expect(
      resolveRole({ email: "ada@example.com.evil.io", emailVerified: true }, "ada@example.com"),
    ).toBe("user");
    expect(resolveRole({ email: "xada@example.com", emailVerified: true }, "ada@example.com")).toBe(
      "user",
    );
  });

  it("accepts an already parsed set", () => {
    expect(resolveRole(verified, new Set(["ada@example.com"]))).toBe("admin");
  });
});
