import { beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { ADMIN_USER, exhaust, freshLimiter, mockEnv, NORMAL_USER, request, state } from "./helpers";

const listSavedJobs = jest.fn<(userId: string, q: unknown, scope: unknown) => Promise<unknown>>();
const saveJob = jest.fn<(userId: string, input: unknown, scope: unknown) => Promise<unknown>>();
const updateSavedJob =
  jest.fn<(userId: string, id: number, patch: unknown, scope: unknown) => Promise<unknown>>();
const deleteSavedJob = jest.fn<(userId: string, id: number) => Promise<void>>();

let errors: typeof import("@ujc/core/errors");
let me: typeof import("@/app/api/v1/me/route");
let saved: typeof import("@/app/api/v1/me/saved-jobs/route");
let savedOne: typeof import("@/app/api/v1/me/saved-jobs/[id]/route");

beforeAll(async () => {
  jest.resetModules();
  mockEnv();
  jest.doMock("@ujc/core/services", () => ({
    ...jest.requireActual<object>("@ujc/core/services"),
    listSavedJobs,
    saveJob,
    updateSavedJob,
    deleteSavedJob,
  }));
  errors = await import("@ujc/core/errors");
  me = await import("@/app/api/v1/me/route");
  saved = await import("@/app/api/v1/me/saved-jobs/route");
  savedOne = await import("@/app/api/v1/me/saved-jobs/[id]/route");
});

beforeEach(async () => {
  await freshLimiter();
  state.user = NORMAL_USER;
  for (const m of [listSavedJobs, saveJob, updateSavedJob, deleteSavedJob]) m.mockReset();
});

const row = {
  id: 7,
  clusterId: 3,
  title: "Backend Engineer",
  company: "Acme",
  location: "London",
  status: "saved",
  notes: null,
  createdAt: new Date("2026-12-10T10:00:00Z"),
  updatedAt: new Date("2026-12-10T10:00:00Z"),
};

const json = (method: string, body: unknown, headers: Record<string, string> = {}) =>
  request("/api/v1/me/saved-jobs", {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
const idCtx = (id: string) => ({ params: Promise.resolve({ id }) });
const idReq = (id: string, method: string, body?: unknown, headers: Record<string, string> = {}) =>
  request(`/api/v1/me/saved-jobs/${id}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

describe("GET /api/v1/me", () => {
  it("returns id, name, email, image and role", async () => {
    const res = await me.GET(request("/api/v1/me"), undefined);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: "user-1",
      name: "Una User",
      email: "una@example.com",
      image: null,
      role: "user",
    });
  });

  it("returns the admin role for an admin", async () => {
    state.user = ADMIN_USER;
    expect((await (await me.GET(request("/api/v1/me"), undefined)).json()).role).toBe("admin");
  });

  it("is 401 when signed out", async () => {
    state.user = null;
    const res = await me.GET(request("/api/v1/me"), undefined);
    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe("unauthorized");
  });
});

describe("GET /api/v1/me/saved-jobs", () => {
  it("lists the caller's saved jobs with parsed filters", async () => {
    listSavedJobs.mockResolvedValue({ data: [row], page: 2, pageSize: 5, total: 6 });
    const res = await saved.GET(
      request("/api/v1/me/saved-jobs?status=applied&page=2&pageSize=5"),
      undefined,
    );
    expect(res.status).toBe(200);
    expect(listSavedJobs).toHaveBeenCalledWith(
      "user-1",
      { status: "applied", page: 2, pageSize: 5 },
      { includeHidden: false },
    );
    expect((await res.json()).total).toBe(6);
  });

  it("caps pageSize at 100 and rejects an unknown status", async () => {
    listSavedJobs.mockResolvedValue({ data: [], page: 1, pageSize: 100, total: 0 });
    await saved.GET(request("/api/v1/me/saved-jobs?pageSize=900"), undefined);
    expect(listSavedJobs).toHaveBeenCalledWith(
      "user-1",
      expect.objectContaining({ pageSize: 100 }),
      { includeHidden: false },
    );
    const bad = await saved.GET(request("/api/v1/me/saved-jobs?status=nope"), undefined);
    expect(bad.status).toBe(400);
  });

  it("is 401 when signed out", async () => {
    state.user = null;
    expect((await saved.GET(request("/api/v1/me/saved-jobs"), undefined)).status).toBe(401);
    expect(listSavedJobs).not.toHaveBeenCalled();
  });
});

describe("saved jobs and hidden sources", () => {
  it("lists with the admin scope for an admin and the public scope for a normal user", async () => {
    listSavedJobs.mockResolvedValue({ data: [], page: 1, pageSize: 20, total: 0 });
    state.user = ADMIN_USER;
    await saved.GET(request("/api/v1/me/saved-jobs"), undefined);
    expect(listSavedJobs).toHaveBeenLastCalledWith(ADMIN_USER.id, expect.anything(), {
      includeHidden: true,
    });
    state.user = NORMAL_USER;
    await saved.GET(request("/api/v1/me/saved-jobs"), undefined);
    expect(listSavedJobs).toHaveBeenLastCalledWith(NORMAL_USER.id, expect.anything(), {
      includeHidden: false,
    });
  });

  it("answers 404 when saving a cluster with no visible posting", async () => {
    saveJob.mockRejectedValue(new errors.NotFoundError("Job not found", "job_not_found"));
    const res = await saved.POST(json("POST", { clusterId: 3 }), undefined);
    expect(res.status).toBe(404);
  });
});

describe("POST /api/v1/me/saved-jobs", () => {
  it("returns 201 for a new row", async () => {
    saveJob.mockResolvedValue({ job: row, created: true });
    const res = await saved.POST(json("POST", { clusterId: 3, status: "applied" }), undefined);
    expect(res.status).toBe(201);
    expect(saveJob).toHaveBeenCalledWith(
      "user-1",
      { clusterId: 3, status: "applied" },
      { includeHidden: false },
    );
    expect((await res.json()).id).toBe(7);
  });

  it("returns 200 with the existing row when already saved", async () => {
    saveJob.mockResolvedValue({ job: row, created: false });
    const res = await saved.POST(json("POST", { clusterId: 3 }), undefined);
    expect(res.status).toBe(200);
  });

  it("returns 404 for an unknown cluster", async () => {
    saveJob.mockRejectedValue(new errors.NotFoundError("Job not found", "job_not_found"));
    const res = await saved.POST(json("POST", { clusterId: 999 }), undefined);
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("job_not_found");
  });

  it.each([
    ["missing clusterId", {}],
    ["string clusterId", { clusterId: "3" }],
    ["zero clusterId", { clusterId: 0 }],
    ["fractional clusterId", { clusterId: 1.5 }],
    ["bad status", { clusterId: 3, status: "hired" }],
    ["notes over 2000 chars", { clusterId: 3, notes: "x".repeat(2001) }],
    ["unknown field", { clusterId: 3, userId: "someone-else" }],
  ])("returns 400 for %s", async (_name, body) => {
    const res = await saved.POST(json("POST", body), undefined);
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("invalid_input");
    expect(saveJob).not.toHaveBeenCalled();
  });

  it("accepts notes of exactly 2000 characters", async () => {
    saveJob.mockResolvedValue({ job: row, created: true });
    const res = await saved.POST(
      json("POST", { clusterId: 3, notes: "x".repeat(2000) }),
      undefined,
    );
    expect(res.status).toBe(201);
  });

  it("returns 400 for a body that is not JSON", async () => {
    const res = await saved.POST(
      request("/api/v1/me/saved-jobs", { method: "POST", body: "{nope" }),
      undefined,
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("invalid_json");
  });

  it("is 401 when signed out", async () => {
    state.user = null;
    expect((await saved.POST(json("POST", { clusterId: 3 }), undefined)).status).toBe(401);
    expect(saveJob).not.toHaveBeenCalled();
  });

  it("refuses a cross-site request even with a valid session", async () => {
    const res = await saved.POST(
      json("POST", { clusterId: 3 }, { origin: "https://evil.example" }),
      undefined,
    );
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("cross_site_request");
    expect(saveJob).not.toHaveBeenCalled();
  });

  it("allows the app's own origin", async () => {
    saveJob.mockResolvedValue({ job: row, created: true });
    const res = await saved.POST(
      json(
        "POST",
        { clusterId: 3 },
        { origin: "http://localhost:3000", "sec-fetch-site": "same-origin" },
      ),
      undefined,
    );
    expect(res.status).toBe(201);
  });

  it("returns 429 after 60 writes", async () => {
    saveJob.mockResolvedValue({ job: row, created: false });
    const { last } = await exhaust(() => saved.POST(json("POST", { clusterId: 3 }), undefined), 60);
    expect(last.status).toBe(429);
  });
});

describe("PATCH /api/v1/me/saved-jobs/{id}", () => {
  it("updates status and notes for the caller", async () => {
    updateSavedJob.mockResolvedValue({ ...row, status: "interview", notes: "Phone screen Friday" });
    const res = await savedOne.PATCH(
      idReq("7", "PATCH", { status: "interview", notes: "Phone screen Friday" }),
      idCtx("7"),
    );
    expect(res.status).toBe(200);
    expect(updateSavedJob).toHaveBeenCalledWith(
      "user-1",
      7,
      { status: "interview", notes: "Phone screen Friday" },
      { includeHidden: false },
    );
  });

  it("returns 404 when the id is not the caller's", async () => {
    updateSavedJob.mockRejectedValue(
      new errors.NotFoundError("Saved job not found", "saved_job_not_found"),
    );
    const res = await savedOne.PATCH(idReq("7", "PATCH", { status: "offer" }), idCtx("7"));
    expect(res.status).toBe(404);
  });

  it.each([
    ["empty body", {}],
    ["bad status", { status: "maybe" }],
    ["long notes", { notes: "x".repeat(2001) }],
    ["clusterId is not editable", { clusterId: 4 }],
  ])("returns 400 for %s", async (_name, body) => {
    const res = await savedOne.PATCH(idReq("7", "PATCH", body), idCtx("7"));
    expect(res.status).toBe(400);
    expect(updateSavedJob).not.toHaveBeenCalled();
  });

  it("returns 400 for a non-numeric id", async () => {
    const res = await savedOne.PATCH(idReq("abc", "PATCH", { status: "offer" }), idCtx("abc"));
    expect(res.status).toBe(400);
  });

  it("is 401 when signed out and 403 cross-site", async () => {
    state.user = null;
    expect(
      (await savedOne.PATCH(idReq("7", "PATCH", { status: "offer" }), idCtx("7"))).status,
    ).toBe(401);
    state.user = NORMAL_USER;
    const cross = await savedOne.PATCH(
      idReq("7", "PATCH", { status: "offer" }, { "sec-fetch-site": "cross-site" }),
      idCtx("7"),
    );
    expect(cross.status).toBe(403);
  });
});

describe("DELETE /api/v1/me/saved-jobs/{id}", () => {
  it("returns 204 with no body", async () => {
    deleteSavedJob.mockResolvedValue();
    const res = await savedOne.DELETE(idReq("7", "DELETE"), idCtx("7"));
    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
    expect(deleteSavedJob).toHaveBeenCalledWith("user-1", 7);
  });

  it("returns 404 for someone else's or a missing id", async () => {
    deleteSavedJob.mockRejectedValue(
      new errors.NotFoundError("Saved job not found", "saved_job_not_found"),
    );
    const res = await savedOne.DELETE(idReq("7", "DELETE"), idCtx("7"));
    expect(res.status).toBe(404);
  });

  it("is 401 when signed out and refuses cross-site", async () => {
    state.user = null;
    expect((await savedOne.DELETE(idReq("7", "DELETE"), idCtx("7"))).status).toBe(401);
    state.user = NORMAL_USER;
    const cross = await savedOne.DELETE(
      idReq("7", "DELETE", undefined, { origin: "https://evil.example" }),
      idCtx("7"),
    );
    expect(cross.status).toBe(403);
    expect(deleteSavedJob).not.toHaveBeenCalled();
  });
});
