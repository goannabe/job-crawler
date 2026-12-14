import { describe, expect, it } from "@jest/globals";
import {
  addJob,
  applyServerJob,
  columnAtX,
  completeMove,
  groupByStatus,
  legacySavedRedirect,
  neighbourInColumn,
  removeJob,
  requestMove,
  resolveView,
  trackerReturnTo,
  updatedAgo,
  type BoardJob,
  type SyncMap,
} from "./tracker-board";

const job = (id: number, status: BoardJob["status"], updatedAt: string): BoardJob => ({
  id,
  clusterId: id,
  title: `Job ${id}`,
  company: "Acme",
  location: null,
  status,
  notes: null,
  url: null,
  salaryText: null,
  appliedAt: null,
  origin: "crawled",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt,
});

describe("groupByStatus", () => {
  it("returns the five columns in enum order, empty when unused", () => {
    const cols = groupByStatus([]);
    expect(Object.keys(cols)).toEqual(["saved", "applied", "interview", "offer", "rejected"]);
    expect(Object.values(cols).every((c) => c.length === 0)).toBe(true);
  });

  it("groups by status and sorts each column by updatedAt desc, id desc on ties", () => {
    const cols = groupByStatus([
      job(1, "saved", "2026-12-01T00:00:00.000Z"),
      job(2, "saved", "2026-12-05T00:00:00.000Z"),
      job(3, "applied", "2026-12-02T00:00:00.000Z"),
      job(4, "saved", "2026-12-05T00:00:00.000Z"),
    ]);
    expect(cols.saved.map((j) => j.id)).toEqual([4, 2, 1]);
    expect(cols.applied.map((j) => j.id)).toEqual([3]);
  });

  it("does not mutate the input", () => {
    const input = [
      job(1, "saved", "2026-12-01T00:00:00.000Z"),
      job(2, "saved", "2026-12-02T00:00:00.000Z"),
    ];
    groupByStatus(input);
    expect(input.map((j) => j.id)).toEqual([1, 2]);
  });
});

describe("requestMove and completeMove", () => {
  const start = [
    job(1, "saved", "2026-12-01T00:00:00.000Z"),
    job(2, "saved", "2026-12-02T00:00:00.000Z"),
  ];
  const t1 = new Date("2026-12-10T10:00:00.000Z");
  const t2 = new Date("2026-12-10T10:00:01.000Z");
  const server = (j: BoardJob, status: BoardJob["status"], updatedAt: string): BoardJob => ({
    ...j,
    status,
    updatedAt,
  });
  const statusOf = (jobs: BoardJob[], id: number) => jobs.find((j) => j.id === id)!.status;

  it("moves optimistically, sends one request and bumps updatedAt", () => {
    const out = requestMove({}, start, 1, "applied", t1);
    expect(out.send).toBe("applied");
    expect(out.jobs.find((j) => j.id === 1)).toMatchObject({
      status: "applied",
      updatedAt: t1.toISOString(),
    });
    expect(out.jobs.find((j) => j.id === 2)).toBe(start[1]);
    expect(out.sync[1]).toEqual({
      confirmed: "saved",
      confirmedUpdatedAt: "2026-12-01T00:00:00.000Z",
      sent: "applied",
      desired: "applied",
    });
    expect(start[0]!.status).toBe("saved");
  });

  it("is a no-op for the same status or an unknown id", () => {
    expect(requestMove({}, start, 1, "saved", t1)).toEqual({ sync: {}, jobs: start, send: null });
    expect(requestMove({}, start, 99, "offer", t1)).toEqual({ sync: {}, jobs: start, send: null });
  });

  it("clears the entry and keeps the later updatedAt on a settled success", () => {
    const a = requestMove({}, start, 1, "applied", t1);
    const done = completeMove(a.sync, a.jobs, 1, {
      ok: true,
      server: server(start[0]!, "applied", "2026-12-10T10:00:05.000Z"),
    });
    expect(done.sync).toEqual({});
    expect(done.send).toBeNull();
    expect(done.jobs.find((j) => j.id === 1)).toMatchObject({
      status: "applied",
      updatedAt: "2026-12-10T10:00:05.000Z",
    });
  });

  it("rolls back to the confirmed status when the only request fails", () => {
    const a = requestMove({}, start, 1, "offer", t1);
    const done = completeMove(a.sync, a.jobs, 1, { ok: false });
    expect(done.jobs).toEqual(start);
    expect(done.sync).toEqual({});
    expect(done.failedTo).toBe("offer");
    expect(done.send).toBeNull();
  });

  it("queues a second move while one is in flight and sends the latest after success", () => {
    const a = requestMove({}, start, 1, "applied", t1);
    const b = requestMove(a.sync, a.jobs, 1, "interview", t2);
    expect(b.send).toBeNull();
    expect(statusOf(b.jobs, 1)).toBe("interview");
    const first = completeMove(b.sync, b.jobs, 1, {
      ok: true,
      server: server(start[0]!, "applied", "2026-12-10T10:00:03.000Z"),
    });
    expect(first.send).toBe("interview");
    expect(first.jobs).toBe(b.jobs);
    expect(first.sync[1]).toMatchObject({ confirmed: "applied", sent: "interview" });
    const second = completeMove(first.sync, first.jobs, 1, {
      ok: true,
      server: server(start[0]!, "interview", "2026-12-10T10:00:04.000Z"),
    });
    expect(second.sync).toEqual({});
    expect(statusOf(second.jobs, 1)).toBe("interview");
  });

  it("never sends two requests for one job at once, however many moves are made", () => {
    let sync: SyncMap = {};
    let jobs = start;
    const sends: (string | null)[] = [];
    for (const to of ["applied", "interview", "offer", "rejected"] as const) {
      const out = requestMove(sync, jobs, 1, to, t2);
      sync = out.sync;
      jobs = out.jobs;
      sends.push(out.send);
    }
    expect(sends).toEqual(["applied", null, null, null]);
    expect(sync[1]!.desired).toBe("rejected");
  });

  it("falls back to the last confirmed status when the queued request also fails", () => {
    const a = requestMove({}, start, 1, "applied", t1);
    const b = requestMove(a.sync, a.jobs, 1, "interview", t2);
    const firstFails = completeMove(b.sync, b.jobs, 1, { ok: false });
    expect(firstFails.send).toBe("interview");
    expect(firstFails.failedTo).toBeNull();
    expect(statusOf(firstFails.jobs, 1)).toBe("interview");
    const secondFails = completeMove(firstFails.sync, firstFails.jobs, 1, { ok: false });
    expect(statusOf(secondFails.jobs, 1)).toBe("saved");
    expect(secondFails.jobs.find((j) => j.id === 1)!.updatedAt).toBe("2026-12-01T00:00:00.000Z");
    expect(secondFails.failedTo).toBe("interview");
    expect(secondFails.sync).toEqual({});
  });

  it("rolls back to what the server confirmed after a success then a failure", () => {
    const a = requestMove({}, start, 1, "applied", t1);
    const b = requestMove(a.sync, a.jobs, 1, "interview", t2);
    const ok = completeMove(b.sync, b.jobs, 1, {
      ok: true,
      server: server(start[0]!, "applied", "2026-12-10T10:00:03.000Z"),
    });
    const fail = completeMove(ok.sync, ok.jobs, 1, { ok: false });
    expect(statusOf(fail.jobs, 1)).toBe("applied");
    expect(fail.jobs.find((j) => j.id === 1)!.updatedAt).toBe("2026-12-10T10:00:03.000Z");
    expect(fail.failedTo).toBe("interview");
  });

  it("does not resend when the user moves back to the confirmed status and the request fails", () => {
    const a = requestMove({}, start, 1, "applied", t1);
    const b = requestMove(a.sync, a.jobs, 1, "saved", t2);
    const done = completeMove(b.sync, b.jobs, 1, { ok: false });
    expect(done.send).toBeNull();
    expect(done.failedTo).toBeNull();
    expect(done.sync).toEqual({});
    expect(done.jobs).toEqual([{ ...start[0]!, updatedAt: start[0]!.updatedAt }, start[1]!]);
  });

  it("keeps jobs independent", () => {
    const a = requestMove({}, start, 1, "applied", t1);
    const b = requestMove(a.sync, a.jobs, 2, "offer", t1);
    expect(b.send).toBe("offer");
    const fail = completeMove(b.sync, b.jobs, 2, { ok: false });
    expect(statusOf(fail.jobs, 1)).toBe("applied");
    expect(statusOf(fail.jobs, 2)).toBe("saved");
    expect(fail.sync[1]).toBeDefined();
  });

  it("drops the entry without sending when the job was deleted mid-flight", () => {
    const a = requestMove({}, start, 1, "applied", t1);
    const b = requestMove(a.sync, a.jobs, 1, "offer", t2);
    const gone = removeJob(b.jobs, 1);
    const done = completeMove(b.sync, gone, 1, { ok: false });
    expect(done.sync).toEqual({});
    expect(done.send).toBeNull();
    expect(done.jobs).toBe(gone);
  });

  it("ignores a completion with no matching entry", () => {
    expect(completeMove({}, start, 1, { ok: false })).toEqual({
      sync: {},
      jobs: start,
      send: null,
      failedTo: null,
    });
  });
});

describe("applyServerJob and removeJob", () => {
  it("takes notes and the later updatedAt, and leaves status alone", () => {
    const jobs = [job(1, "interview", "2026-12-10T00:00:00.000Z")];
    const merged = applyServerJob({}, jobs, {
      ...jobs[0]!,
      status: "applied",
      notes: "hi",
      updatedAt: "2026-12-09T00:00:00.000Z",
    });
    expect(merged.jobs[0]).toMatchObject({
      status: "interview",
      notes: "hi",
      updatedAt: "2026-12-10T00:00:00.000Z",
    });
    expect(merged.sync).toEqual({});
  });

  it("keeps a notes save made during a move when that move then fails", () => {
    const start = [job(1, "saved", "2026-12-01T00:00:00.000Z")];
    const moved = requestMove({}, start, 1, "applied", new Date("2026-12-10T10:00:00.000Z"));
    const noted = applyServerJob(moved.sync, moved.jobs, {
      ...start[0]!,
      notes: "call Sam",
      updatedAt: "2026-12-10T10:00:02.000Z",
    });
    expect(noted.sync[1]!.confirmedUpdatedAt).toBe("2026-12-10T10:00:02.000Z");
    const failed = completeMove(noted.sync, noted.jobs, 1, { ok: false });
    expect(failed.jobs[0]).toMatchObject({
      status: "saved",
      notes: "call Sam",
      updatedAt: "2026-12-10T10:00:02.000Z",
    });
  });

  it("takes edited details and the date applied from the server, and leaves status alone", () => {
    const jobs = [job(1, "interview", "2026-12-10T00:00:00.000Z")];
    const merged = applyServerJob({}, jobs, {
      ...jobs[0]!,
      status: "applied",
      title: "Staff Engineer",
      company: "Beta",
      location: "Leeds",
      url: "https://example.com/a",
      salaryText: "£90k",
      appliedAt: "2026-12-02",
      updatedAt: "2026-12-11T00:00:00.000Z",
    });
    expect(merged.jobs[0]).toMatchObject({
      status: "interview",
      title: "Staff Engineer",
      company: "Beta",
      location: "Leeds",
      url: "https://example.com/a",
      salaryText: "£90k",
      appliedAt: "2026-12-02",
      updatedAt: "2026-12-11T00:00:00.000Z",
    });
  });

  it("keeps the date applied of a move in flight when a details response arrives", () => {
    const start = [job(1, "saved", "2026-12-01T00:00:00.000Z")];
    const moved = requestMove({}, start, 1, "applied", new Date("2026-12-10T10:00:00.000Z"));
    const merged = applyServerJob(moved.sync, moved.jobs, {
      ...start[0]!,
      appliedAt: "2026-11-30",
      title: "Renamed",
      updatedAt: "2026-12-10T10:00:02.000Z",
    });
    expect(merged.jobs[0]).toMatchObject({ status: "applied", appliedAt: null, title: "Renamed" });
  });

  it("ignores a stale date applied from an older details response", () => {
    const jobs = [{ ...job(1, "applied", "2026-12-10T10:00:05.000Z"), appliedAt: "2026-12-10" }];
    const merged = applyServerJob({}, jobs, {
      ...jobs[0]!,
      appliedAt: null,
      notes: "late",
      updatedAt: "2026-12-10T10:00:01.000Z",
    });
    expect(merged.jobs[0]).toMatchObject({ appliedAt: "2026-12-10", notes: "late" });
  });

  it("takes a newer date applied from a details response", () => {
    const jobs = [job(1, "applied", "2026-12-10T10:00:00.000Z")];
    const merged = applyServerJob({}, jobs, {
      ...jobs[0]!,
      appliedAt: "2026-12-02",
      updatedAt: "2026-12-10T10:00:09.000Z",
    });
    expect(merged.jobs[0]!.appliedAt).toBe("2026-12-02");
  });

  it("removes by id", () => {
    expect(removeJob([job(1, "saved", "x"), job(2, "saved", "x")], 1).map((j) => j.id)).toEqual([
      2,
    ]);
  });
});

describe("completeMove and the date applied", () => {
  it("shows the date the server set when a move to Applied is confirmed", () => {
    const start = [job(1, "saved", "2026-12-01T00:00:00.000Z")];
    const moved = requestMove({}, start, 1, "applied", new Date("2026-12-10T10:00:00.000Z"));
    const done = completeMove(moved.sync, moved.jobs, 1, {
      ok: true,
      server: {
        ...start[0]!,
        status: "applied",
        appliedAt: "2026-12-10",
        updatedAt: "2026-12-10T10:00:05.000Z",
      },
    });
    expect(done.jobs[0]).toMatchObject({ status: "applied", appliedAt: "2026-12-10" });
  });
});

describe("addJob", () => {
  it("puts a new job first and never duplicates an id", () => {
    const existing = [job(1, "saved", "x"), job(2, "applied", "x")];
    const created = { ...job(3, "interview", "x"), origin: "manual" as const };
    expect(addJob(existing, created).map((j) => j.id)).toEqual([3, 1, 2]);
    expect(addJob(existing, { ...existing[0]!, title: "New" }).map((j) => j.title)).toEqual([
      "New",
      "Job 2",
    ]);
    expect(existing).toHaveLength(2);
  });

  it("lands the job in the column it started in", () => {
    const created = { ...job(3, "offer", "2026-12-14T00:00:00.000Z"), origin: "imported" as const };
    expect(groupByStatus(addJob([], created)).offer.map((j) => j.id)).toEqual([3]);
  });
});

describe("updatedAgo", () => {
  const now = new Date("2026-12-14T12:00:00.000Z");
  it.each([
    ["2026-12-14T11:30:00.000Z", "updated less than an hour ago"],
    ["2026-12-14T11:00:00.000Z", "updated 1 hour ago"],
    ["2026-12-14T07:00:00.000Z", "updated 5 hours ago"],
    ["2026-12-13T12:00:00.000Z", "updated 1 day ago"],
    ["2026-12-04T12:00:00.000Z", "updated 10 days ago"],
    ["2026-10-14T12:00:00.000Z", "updated 2 months ago"],
    ["2024-12-01T12:00:00.000Z", "updated 2 years ago"],
    ["2026-12-15T12:00:00.000Z", "updated just now"],
    ["garbage", "updated just now"],
  ])("%s -> %s", (iso, expected) => {
    expect(updatedAgo(iso, now)).toBe(expected);
  });
});

describe("view and legacy redirect", () => {
  it("defaults to the board and only accepts list", () => {
    expect(resolveView(undefined)).toBe("board");
    expect(resolveView("nope")).toBe("board");
    expect(resolveView("list")).toBe("list");
    expect(resolveView(["list", "board"])).toBe("list");
  });

  it("sends old saved-jobs links to the list view and keeps the query", () => {
    expect(legacySavedRedirect({})).toBe("/tracker?view=list");
    expect(legacySavedRedirect({ status: "applied", page: "2" })).toBe(
      "/tracker?status=applied&page=2&view=list",
    );
    expect(legacySavedRedirect({ tag: ["a", "b"], view: "board" })).toBe(
      "/tracker?tag=a&tag=b&view=list",
    );
  });
});

describe("trackerReturnTo", () => {
  it("keeps status, page and view only", () => {
    expect(trackerReturnTo({})).toBe("/tracker");
    expect(trackerReturnTo({ view: "list", status: "applied", page: "3", x: "1" })).toBe(
      "/tracker?status=applied&page=3&view=list",
    );
    expect(trackerReturnTo({ status: ["offer", "saved"] })).toBe("/tracker?status=offer");
  });
});

describe("columnAtX", () => {
  const cols = [
    { id: "tall", left: 0, right: 200 },
    { id: "short", left: 212, right: 412 },
    { id: "far", left: 424, right: 624 },
  ];
  it("picks the column whose x-range contains the centre, whatever its height", () => {
    expect(columnAtX(300, cols)).toBe("short");
    expect(columnAtX(100, cols)).toBe("tall");
    expect(columnAtX(624, cols)).toBe("far");
  });
  it("picks the nearest column in a gap or outside the board", () => {
    expect(columnAtX(205, cols)).toBe("tall");
    expect(columnAtX(209, cols)).toBe("short");
    expect(columnAtX(-50, cols)).toBe("tall");
    expect(columnAtX(900, cols)).toBe("far");
  });
  it("returns null with no columns", () => {
    expect(columnAtX(10, [])).toBeNull();
  });
});

describe("neighbourInColumn", () => {
  const jobs = [
    job(1, "saved", "2026-12-03T00:00:00.000Z"),
    job(2, "saved", "2026-12-02T00:00:00.000Z"),
    job(3, "saved", "2026-12-01T00:00:00.000Z"),
    job(4, "applied", "2026-12-05T00:00:00.000Z"),
  ];
  it("prefers the next card, then the previous, in the same column", () => {
    expect(neighbourInColumn(jobs, 1)).toBe(2);
    expect(neighbourInColumn(jobs, 2)).toBe(3);
    expect(neighbourInColumn(jobs, 3)).toBe(2);
  });
  it("is null for an only card or unknown id", () => {
    expect(neighbourInColumn(jobs, 4)).toBeNull();
    expect(neighbourInColumn(jobs, 99)).toBeNull();
  });
});
