import { describe, expect, it } from "@jest/globals";
import { clearJobDetailCache, jobDetailCache } from "./job-detail-cache";

describe("jobDetailCache", () => {
  it("returns what was stored and forgets everything when cleared", () => {
    jobDetailCache.set(1, { clusterId: 1 });
    expect(jobDetailCache.has(1)).toBe(true);
    expect(jobDetailCache.get(1)).toEqual({ clusterId: 1 });
    clearJobDetailCache();
    expect(jobDetailCache.has(1)).toBe(false);
    expect(jobDetailCache.get(1)).toBeUndefined();
  });
});
