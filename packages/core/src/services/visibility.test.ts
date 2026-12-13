import { describe, expect, it } from "@jest/globals";
import { Prisma } from "../db";
import {
  ADMIN_SCOPE,
  PUBLIC_SCOPE,
  scopeFor,
  seesHidden,
  sourceKeySchema,
  sourceVisibilityPatchSchema,
  visibleSourceSql,
  visibleSourceWhere,
} from "./visibility";

describe("viewer scope", () => {
  it("gives only admins the hidden sources", () => {
    expect(scopeFor("admin")).toBe(ADMIN_SCOPE);
    for (const role of ["user", "", null, undefined, "Admin", "root"])
      expect(scopeFor(role)).toBe(PUBLIC_SCOPE);
  });

  it("treats a missing or empty scope as public", () => {
    expect(seesHidden(undefined)).toBe(false);
    expect(seesHidden({})).toBe(false);
    expect(seesHidden(PUBLIC_SCOPE)).toBe(false);
    expect(seesHidden(ADMIN_SCOPE)).toBe(true);
  });

  it("cannot be changed by callers", () => {
    expect(Object.isFrozen(PUBLIC_SCOPE)).toBe(true);
    expect(Object.isFrozen(ADMIN_SCOPE)).toBe(true);
  });
});

describe("visibility query fragments", () => {
  it("adds a visibility condition for the public and nothing for admins", () => {
    expect(visibleSourceSql("sv", PUBLIC_SCOPE).sql).toBe("AND sv.public_visible");
    expect(visibleSourceSql("sv", undefined).sql).toBe("AND sv.public_visible");
    expect(visibleSourceSql("sv", ADMIN_SCOPE)).toBe(Prisma.empty);
    expect(() => visibleSourceSql("sv; DROP TABLE jobs", PUBLIC_SCOPE)).toThrow(
      "Invalid SQL alias",
    );
    expect(() => visibleSourceSql("sv", ADMIN_SCOPE)).not.toThrow();
    expect(visibleSourceWhere(PUBLIC_SCOPE)).toEqual({ publicVisible: true });
    expect(visibleSourceWhere(ADMIN_SCOPE)).toEqual({});
  });
});

describe("source schemas", () => {
  it("accepts only a boolean publicVisible and nothing else", () => {
    expect(sourceVisibilityPatchSchema.safeParse({ publicVisible: false }).success).toBe(true);
    for (const bad of [{}, { publicVisible: "true" }, { publicVisible: 1 }, { enabled: true }])
      expect(sourceVisibilityPatchSchema.safeParse(bad).success).toBe(false);
    expect(
      sourceVisibilityPatchSchema.safeParse({ publicVisible: true, enabled: false }).success,
    ).toBe(false);
  });

  it("accepts the seeded keys and rejects odd ones", () => {
    for (const ok of ["apify", "reed-software", "greenhouse-monzo", "a.b_c-1"])
      expect(sourceKeySchema.safeParse(ok).success).toBe(true);
    for (const bad of ["", ".x", "-x", "a b", "a/b", "x".repeat(101)])
      expect(sourceKeySchema.safeParse(bad).success).toBe(false);
  });
});
