import { describe, expect, it } from "@jest/globals";
import {
  buildListHref,
  buildListQuery,
  pageHref,
  pageSizeChangeHref,
  resolveJob,
  resolvePage,
  resolvePageSize,
} from "./job-list-url";

describe("resolvePageSize", () => {
  it("accepts the configured options", () => {
    expect(resolvePageSize("20")).toBe(20);
    expect(resolvePageSize("50")).toBe(50);
    expect(resolvePageSize("100")).toBe(100);
  });

  it.each([undefined, null, "", "abc", "0", "-5", "25", "101", "1e2", "50.5"])(
    "falls back to the default for %j",
    (raw) => {
      expect(resolvePageSize(raw)).toBe(20);
    },
  );
});

describe("resolvePage and resolveJob", () => {
  it("parse positive integers and otherwise fall back", () => {
    expect(resolvePage("6")).toBe(6);
    expect(resolvePage("0")).toBe(1);
    expect(resolvePage("x")).toBe(1);
    expect(resolvePage(undefined)).toBe(1);
    expect(resolveJob("1447")).toBe(1447);
    expect(resolveJob("0")).toBeNull();
    expect(resolveJob("abc")).toBeNull();
    expect(resolveJob(undefined)).toBeNull();
  });
});

describe("buildListQuery", () => {
  it("keeps unrelated params while changing the page", () => {
    const query = buildListQuery({ q: "engineer", remote: "hybrid", job: "5" }, { page: 3 });
    const qs = new URLSearchParams(query);
    expect(qs.get("q")).toBe("engineer");
    expect(qs.get("remote")).toBe("hybrid");
    expect(qs.get("page")).toBe("3");
    expect(qs.get("job")).toBe("5");
  });

  it("drops page for page 1 and drops job when asked", () => {
    expect(buildListQuery({ q: "a", page: "4", job: "9" }, { page: 1, job: null })).toBe("?q=a");
    expect(buildListQuery({ page: "2" }, { page: null })).toBe("");
  });

  it("sets and clears the job param without touching page or pageSize", () => {
    const opened = new URLSearchParams(buildListQuery({ page: "4", pageSize: "50" }, { job: 77 }));
    expect(opened.get("job")).toBe("77");
    expect(opened.get("page")).toBe("4");
    expect(opened.get("pageSize")).toBe("50");
    expect(buildListQuery(opened, { job: null })).toBe("?page=4&pageSize=50");
  });

  it("writes pageSize unless it is the default", () => {
    expect(buildListQuery({}, { pageSize: 50 })).toBe("?pageSize=50");
    expect(buildListQuery({ pageSize: "50" }, { pageSize: 20 })).toBe("");
  });

  it("accepts URLSearchParams and ignores empty or array values sensibly", () => {
    expect(buildListQuery(new URLSearchParams("q=x&page=2"), { job: 3 })).toBe("?q=x&page=2&job=3");
    expect(buildListQuery({ q: ["first", "second"], location: "" }, {})).toBe("?q=first");
  });

  it("encodes values", () => {
    expect(buildListQuery({ q: "c++ & rust" }, { page: 2 })).toBe("?q=c%2B%2B+%26+rust&page=2");
  });
});

describe("href helpers", () => {
  it("build page links that keep filters and pageSize and close the drawer", () => {
    expect(pageHref("/", { q: "a", pageSize: "50", job: "3" }, 2)).toBe("/?q=a&pageSize=50&page=2");
  });

  it("resets to page 1 and closes the drawer when the page size changes", () => {
    expect(pageSizeChangeHref("/", { q: "a", page: "7", job: "3" }, 100)).toBe(
      "/?q=a&pageSize=100",
    );
  });

  it("builds a bare path when nothing is set", () => {
    expect(buildListHref("/", {}, { page: 1 })).toBe("/");
  });
});
