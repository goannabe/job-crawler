import { describe, expect, it } from "@jest/globals";
import { APP_CONFIG } from "../config";
import { normalizePaging } from "./pagination";

describe("normalizePaging", () => {
  it("defaults to page 1 and the configured page size", () => {
    expect(normalizePaging()).toEqual({ page: 1, pageSize: APP_CONFIG.pagination.defaultPageSize });
  });

  it("accepts 100 and caps anything above at 100", () => {
    expect(APP_CONFIG.pagination.maxPageSize).toBe(100);
    expect(normalizePaging(1, 100).pageSize).toBe(100);
    expect(normalizePaging(3, 101)).toEqual({ page: 3, pageSize: 100 });
    expect(normalizePaging(1, 5000).pageSize).toBe(100);
  });

  it("floors page and pageSize at 1", () => {
    expect(normalizePaging(0, 0)).toEqual({ page: 1, pageSize: 1 });
    expect(normalizePaging(-4, -2)).toEqual({ page: 1, pageSize: 1 });
  });
});
