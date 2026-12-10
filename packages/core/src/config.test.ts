import { describe, expect, it } from "@jest/globals";
import { APP_CONFIG } from "./config";

describe("APP_CONFIG", () => {
  it("is deeply frozen", () => {
    expect(Object.isFrozen(APP_CONFIG)).toBe(true);
    expect(Object.isFrozen(APP_CONFIG.pagination)).toBe(true);
    expect(Object.isFrozen(APP_CONFIG.pagination.pageSizeOptions)).toBe(true);
    expect(Object.isFrozen(APP_CONFIG.crawl)).toBe(true);
    expect(Object.isFrozen(APP_CONFIG.rateLimit)).toBe(true);
    expect(Object.isFrozen(APP_CONFIG.http)).toBe(true);
  });

  it("rejects writes", () => {
    const mutable = APP_CONFIG as unknown as { pagination: { maxPageSize: number } };
    expect(() => {
      mutable.pagination.maxPageSize = 1;
    }).toThrow(TypeError);
    expect(APP_CONFIG.pagination.maxPageSize).toBe(100);
  });

  it("fixes the country to the UK", () => {
    expect(APP_CONFIG.crawl.country).toBe("GB");
  });

  it("keeps the page size options consistent", () => {
    const { pageSizeOptions, defaultPageSize, maxPageSize } = APP_CONFIG.pagination;
    expect(pageSizeOptions).toContain(defaultPageSize);
    expect(Math.max(...pageSizeOptions)).toBe(maxPageSize);
  });
});
