import { describe, expect, it } from "@jest/globals";
import { savedJobCreateSchema, savedJobPatchSchema } from "./saved-jobs";

describe("savedJobCreateSchema", () => {
  it("accepts a cluster id with optional status and notes", () => {
    expect(savedJobCreateSchema.parse({ clusterId: 4 })).toEqual({ clusterId: 4 });
    expect(savedJobCreateSchema.parse({ clusterId: 4, status: "applied", notes: "hi" })).toEqual({
      clusterId: 4,
      status: "applied",
      notes: "hi",
    });
  });

  it("turns blank notes into null", () => {
    expect(savedJobCreateSchema.parse({ clusterId: 4, notes: "   " }).notes).toBeNull();
  });

  it.each([
    [{}],
    [{ clusterId: 0 }],
    [{ clusterId: -1 }],
    [{ clusterId: 2.5 }],
    [{ clusterId: "4" }],
    [{ clusterId: 4, status: "hired" }],
    [{ clusterId: 4, notes: "x".repeat(2001) }],
    [{ clusterId: 4, userId: "x" }],
    [{ clusterId: 99_999_999_999 }],
  ])("rejects %j", (body) => {
    expect(savedJobCreateSchema.safeParse(body).success).toBe(false);
  });

  it("allows notes of exactly 2000 characters", () => {
    expect(savedJobCreateSchema.safeParse({ clusterId: 1, notes: "x".repeat(2000) }).success).toBe(
      true,
    );
  });
});

describe("savedJobPatchSchema", () => {
  it("needs at least one field", () => {
    expect(savedJobPatchSchema.safeParse({}).success).toBe(false);
    expect(savedJobPatchSchema.safeParse({ status: "offer" }).success).toBe(true);
    expect(savedJobPatchSchema.safeParse({ notes: null }).success).toBe(true);
  });

  it("does not let a client move a row to another cluster or user", () => {
    expect(savedJobPatchSchema.safeParse({ clusterId: 2 }).success).toBe(false);
    expect(savedJobPatchSchema.safeParse({ userId: "u" }).success).toBe(false);
  });
});
