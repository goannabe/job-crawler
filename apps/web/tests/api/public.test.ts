import { afterEach, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { exhaust, freshLimiter, mockEnv, request } from "./helpers";

const searchJobs = jest.fn<(p: unknown) => Promise<unknown>>();
const getJob = jest.fn<(id: number) => Promise<unknown>>();
const getStats = jest.fn<() => Promise<unknown>>();

let jobs: typeof import("@/app/api/v1/jobs/route");
let job: typeof import("@/app/api/v1/jobs/[clusterId]/route");
let stats: typeof import("@/app/api/v1/stats/route");

beforeAll(async () => {
  jest.resetModules();
  mockEnv();
  jest.doMock("@ujc/core/services", () => ({
    ...jest.requireActual<object>("@ujc/core/services"),
    searchJobs,
    getJob,
    getStats,
  }));
  jobs = await import("@/app/api/v1/jobs/route");
  job = await import("@/app/api/v1/jobs/[clusterId]/route");
  stats = await import("@/app/api/v1/stats/route");
});

beforeEach(async () => {
  await freshLimiter();
  searchJobs.mockReset();
  getJob.mockReset();
  getStats.mockReset();
});

const page = { data: [], page: 1, pageSize: 20, total: 0 };

describe("GET /api/v1/jobs", () => {
  it("returns the list envelope and passes parsed filters to the service", async () => {
    searchJobs.mockResolvedValue({
      ...page,
      data: [{ clusterId: 1, title: "Engineer" }],
      total: 1,
    });
    const res = await jobs.GET(
      request(
        "/api/v1/jobs?q=engineer&location=London&remote=hybrid&employmentType=full_time&source=reed&salaryMin=50000&postedWithinDays=7&sort=salary&page=2&pageSize=10",
      ),
      undefined,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ...page,
      data: [{ clusterId: 1, title: "Engineer" }],
      total: 1,
    });
    expect(searchJobs).toHaveBeenCalledWith({
      q: "engineer",
      location: "London",
      remote: "hybrid",
      employmentType: "full_time",
      source: "reed",
      salaryMin: 50000,
      postedWithinDays: 7,
      sort: "salary",
      page: 2,
      pageSize: 10,
    });
  });

  it("uses defaults and caps pageSize at 100", async () => {
    searchJobs.mockResolvedValue(page);
    await jobs.GET(request("/api/v1/jobs"), undefined);
    expect(searchJobs).toHaveBeenLastCalledWith({ sort: "newest", page: 1, pageSize: 20 });
    await jobs.GET(request("/api/v1/jobs?pageSize=999"), undefined);
    expect(searchJobs).toHaveBeenLastCalledWith(expect.objectContaining({ pageSize: 100 }));
  });

  it("sets rate limit headers on success", async () => {
    searchJobs.mockResolvedValue(page);
    const res = await jobs.GET(request("/api/v1/jobs"), undefined);
    expect(res.headers.get("X-RateLimit-Limit")).toBe("60");
    expect(res.headers.get("X-RateLimit-Remaining")).toBe("59");
    expect(Number(res.headers.get("X-RateLimit-Reset"))).toBeGreaterThan(Date.now() / 1000);
  });

  it("returns 400 with details for invalid input and never calls the service", async () => {
    const res = await jobs.GET(request("/api/v1/jobs?remote=moon&page=0"), undefined);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("invalid_input");
    expect(body.error.details.map((d: { path: string }) => d.path).sort()).toEqual([
      "page",
      "remote",
    ]);
    expect(searchJobs).not.toHaveBeenCalled();
  });

  it("returns 429 with Retry-After after 60 requests", async () => {
    searchJobs.mockResolvedValue(page);
    const { last, all } = await exhaust(() => jobs.GET(request("/api/v1/jobs"), undefined), 60);
    expect(all.slice(0, 60).every((r) => r.status === 200)).toBe(true);
    expect(last.status).toBe(429);
    expect(Number(last.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(last.headers.get("X-RateLimit-Remaining")).toBe("0");
    expect((await last.json()).error.code).toBe("rate_limited");
  });

  it("rate limits per IP", async () => {
    searchJobs.mockResolvedValue(page);
    await exhaust(() => jobs.GET(request("/api/v1/jobs"), undefined), 60);
    const other = await jobs.GET(
      request("/api/v1/jobs", { headers: { "x-forwarded-for": "198.51.100.9" } }),
      undefined,
    );
    expect(other.status).toBe(200);
  });

  describe("on unexpected errors", () => {
    beforeEach(() => {
      jest.spyOn(console, "error").mockImplementation(() => {});
    });
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it("returns 500 without leaking internals", async () => {
      searchJobs.mockRejectedValue(
        new Error("connect ECONNREFUSED 10.0.0.5:5432 password=hunter2"),
      );
      const res = await jobs.GET(request("/api/v1/jobs"), undefined);
      expect(res.status).toBe(500);
      const text = await res.text();
      expect(JSON.parse(text)).toEqual({
        error: { code: "internal_error", message: "Internal server error" },
      });
      expect(text).not.toContain("hunter2");
    });
  });

  it("keeps serving, with the per-instance limiter, when the rate limit store is down", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    const { setRateLimitStore } = await import("@/lib/api/rate-limit");
    setRateLimitStore({
      hit: async () => {
        throw new Error("redis down");
      },
    });
    searchJobs.mockResolvedValue(page);
    const res = await jobs.GET(request("/api/v1/jobs"), undefined);
    expect(res.status).toBe(200);
    expect(res.headers.get("X-RateLimit-Limit")).toBe("60");
    jest.restoreAllMocks();
  });
});

describe("GET /api/v1/jobs/{clusterId}", () => {
  const call = (id: string) =>
    job.GET(request(`/api/v1/jobs/${id}`), { params: Promise.resolve({ clusterId: id }) });

  it("returns the job with every source", async () => {
    getJob.mockResolvedValue({ clusterId: 7, dedupeKey: "k", jobs: [{ id: 1 }] });
    const res = await call("7");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ clusterId: 7, dedupeKey: "k", jobs: [{ id: 1 }] });
    expect(getJob).toHaveBeenCalledWith(7);
  });

  it("returns 404 for an unknown cluster", async () => {
    getJob.mockResolvedValue(null);
    const res = await call("404404");
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("not_found");
  });

  it.each(["abc", "0", "-3", "1.5"])("returns 400 for malformed id %j", async (id) => {
    const res = await call(id);
    expect(res.status).toBe(400);
    expect(getJob).not.toHaveBeenCalled();
  });

  it("returns 429 once the read limit is spent", async () => {
    getJob.mockResolvedValue(null);
    const { last } = await exhaust(() => call("1"), 60);
    expect(last.status).toBe(429);
  });
});

describe("GET /api/v1/stats", () => {
  it("returns the counts", async () => {
    getStats.mockResolvedValue({ jobs: 10, clusters: 8, duplicates: 2, sources: 4 });
    const res = await stats.GET(request("/api/v1/stats"), undefined);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ jobs: 10, clusters: 8, duplicates: 2, sources: 4 });
  });

  it("returns 429 once the read limit is spent", async () => {
    getStats.mockResolvedValue({});
    const { last } = await exhaust(() => stats.GET(request("/api/v1/stats"), undefined), 60);
    expect(last.status).toBe(429);
    expect(last.headers.get("Retry-After")).not.toBeNull();
  });
});
