import { describe, expect, it } from "@jest/globals";
import {
  formatPct,
  lowestFiles,
  renderCoverageSummary,
  type CoverageSummary,
  type FileSummary,
} from "./coverage";

function file(pct: number, total = 10): FileSummary {
  const metric = { total, covered: Math.round((total * pct) / 100), pct };
  return { statements: metric, branches: metric, functions: metric, lines: metric };
}

const empty: FileSummary = {
  statements: { total: 0, covered: 0, pct: 100 },
  branches: { total: 0, covered: 0, pct: 100 },
  functions: { total: 0, covered: 0, pct: 100 },
  lines: { total: 0, covered: 0, pct: 100 },
};

const summary: CoverageSummary = {
  total: file(60, 100),
  "/repo/a.ts": file(90),
  "/repo/b.ts": file(10),
  "/repo/c.ts": file(10, 50),
  "/repo/empty.ts": empty,
};

describe("lowestFiles", () => {
  it("sorts ascending, breaks ties by size, skips total and empty files, and relativises paths", () => {
    expect(lowestFiles(summary, "/repo", 10).map((f) => f.file)).toEqual(["c.ts", "b.ts", "a.ts"]);
  });

  it("limits the number of files", () => {
    expect(lowestFiles(summary, "/repo", 1)).toHaveLength(1);
  });

  it("keeps paths outside the root untouched", () => {
    const outside: CoverageSummary = { total: file(50), "/other/x.ts": file(5) };
    expect(lowestFiles(outside, "/repo", 5)[0]?.file).toBe("/other/x.ts");
  });
});

describe("formatPct", () => {
  it("prints n/a when nothing is measurable and 2 decimals otherwise", () => {
    expect(formatPct(empty.lines)).toBe("n/a");
    expect(formatPct({ total: 3, covered: 1, pct: 33.333 })).toBe("33.33%");
    expect(formatPct({ total: 3, covered: 1, pct: "Unknown" })).toBe("100.00%");
  });
});

describe("renderCoverageSummary", () => {
  it("renders the totals row and the lowest files", () => {
    const text = renderCoverageSummary("Unit", summary, "/repo", 2);
    expect(text).toContain("## Unit");
    expect(text).toContain("60.00% (60/100)");
    expect(text).toContain("| c.ts |");
    expect(text).not.toContain("| a.ts |");
  });
});
