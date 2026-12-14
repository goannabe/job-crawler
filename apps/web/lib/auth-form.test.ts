import { describe, expect, it } from "@jest/globals";
import { authErrorMessage, signInErrorNotice, validateAuthFields } from "./auth-form";

const ok = { name: "Ada", email: "ada@example.com", password: "longenough", confirm: "longenough" };

describe("validateAuthFields", () => {
  it("accepts good sign-up and sign-in input", () => {
    expect(validateAuthFields("signup", ok)).toEqual({});
    expect(validateAuthFields("signin", { ...ok, name: "", confirm: "" })).toEqual({});
  });

  it("flags each bad sign-up field", () => {
    const errors = validateAuthFields("signup", {
      name: " ",
      email: "nope",
      password: "short",
      confirm: "other",
    });
    expect(Object.keys(errors).sort()).toEqual(["confirm", "email", "name", "password"]);
    expect(errors.password).toContain("8");
  });

  it("limits the password length at both ends", () => {
    expect(
      validateAuthFields("signup", { ...ok, password: "x".repeat(7), confirm: "x".repeat(7) })
        .password,
    ).toBeDefined();
    expect(
      validateAuthFields("signup", { ...ok, password: "x".repeat(8), confirm: "x".repeat(8) })
        .password,
    ).toBeUndefined();
    expect(
      validateAuthFields("signup", { ...ok, password: "x".repeat(129), confirm: "x".repeat(129) })
        .password,
    ).toContain("128");
  });

  it("only asks sign-in for an email and a password", () => {
    expect(
      Object.keys(validateAuthFields("signin", { ...ok, email: "", password: "" })).sort(),
    ).toEqual(["email", "password"]);
  });
});

describe("authErrorMessage", () => {
  it("maps rate limits, network failures and credentials", () => {
    expect(authErrorMessage("signin", { status: 429 })).toContain("Too many");
    expect(authErrorMessage("signin", { status: 0 })).toContain("Could not reach");
    expect(authErrorMessage("signin", { status: 401, code: "INVALID_EMAIL_OR_PASSWORD" })).toBe(
      "Wrong email or password.",
    );
  });

  it("explains an oversized request", () => {
    expect(authErrorMessage("signin", { status: 413 })).toContain("too large");
  });

  it("gives one generic message when the sign-up email is taken", () => {
    expect(authErrorMessage("signup", { status: 422, code: "SIGN_UP_FAILED" })).toContain(
      "sign in instead",
    );
  });

  it("explains short and long passwords", () => {
    expect(authErrorMessage("signup", { status: 400, code: "PASSWORD_TOO_SHORT" })).toContain("8");
    expect(authErrorMessage("signup", { status: 400, code: "PASSWORD_TOO_LONG" })).toContain("128");
  });
});

describe("signInErrorNotice", () => {
  it("is empty without an error", () => {
    expect(signInErrorNotice(undefined)).toBeNull();
  });
  it("explains the account-linking refusal and falls back for other errors", () => {
    expect(signInErrorNotice("account_not_linked")).toContain("Google could not be linked");
    expect(signInErrorNotice("access_denied")).toContain("Google sign-in did not finish");
  });
});
