import { describe, expect, it } from "@jest/globals";
import {
  advisoryId,
  decideAudit,
  evaluate,
  extractAdvisories,
  parseAllowList,
  renderAuditSummary,
  type AuditReport,
} from "./audit";

const report: AuditReport = {
  metadata: { vulnerabilities: { moderate: 1, high: 2, critical: 1, total: 4 } },
  vulnerabilities: {
    lib: {
      name: "lib",
      severity: "critical",
      via: [
        {
          name: "lib",
          title: "Bad | thing",
          url: "https://github.com/advisories/GHSA-aaaa-aaaa-aaaa",
          severity: "critical",
        },
      ],
    },
    parent: { name: "parent", severity: "critical", via: ["lib"] },
    slow: {
      name: "slow",
      severity: "high",
      via: [
        {
          name: "slow",
          title: "ReDoS",
          url: "https://github.com/advisories/GHSA-bbbb-bbbb-bbbb",
          severity: "high",
        },
      ],
    },
    other: {
      name: "other",
      severity: "high",
      via: [
        {
          name: "other",
          title: "ReDoS",
          url: "https://github.com/advisories/GHSA-bbbb-bbbb-bbbb",
          severity: "high",
        },
      ],
    },
    mild: {
      name: "mild",
      severity: "moderate",
      via: [
        {
          title: "Mild",
          url: "https://github.com/advisories/GHSA-cccc-cccc-cccc",
          severity: "moderate",
        },
      ],
    },
  },
};

describe("extractAdvisories", () => {
  it("dedupes by advisory id, merges packages and sorts by severity", () => {
    const advisories = extractAdvisories(report);
    expect(advisories.map((a) => a.id)).toEqual([
      "GHSA-aaaa-aaaa-aaaa",
      "GHSA-bbbb-bbbb-bbbb",
      "GHSA-cccc-cccc-cccc",
    ]);
    expect(advisories[1]?.packages).toEqual(["slow", "other"]);
    expect(advisories[2]?.packages).toEqual(["mild"]);
  });

  it("ignores string vias and empty reports", () => {
    expect(extractAdvisories({})).toEqual([]);
  });

  it("takes the id from the last url segment", () => {
    expect(advisoryId("https://github.com/advisories/GHSA-x/")).toBe("GHSA-x");
  });
});

describe("evaluate", () => {
  const advisories = extractAdvisories(report);

  it("blocks high and critical advisories that are not allow-listed", () => {
    const result = evaluate(advisories, "high", []);
    expect(result.blocking.map((a) => a.id)).toEqual([
      "GHSA-aaaa-aaaa-aaaa",
      "GHSA-bbbb-bbbb-bbbb",
    ]);
    expect(result.other.map((a) => a.id)).toEqual(["GHSA-cccc-cccc-cccc"]);
  });

  it("moves allow-listed advisories out of the blocking list with their reason", () => {
    const result = evaluate(advisories, "high", [
      { id: "GHSA-bbbb-bbbb-bbbb", reason: "dev only" },
    ]);
    expect(result.blocking.map((a) => a.id)).toEqual(["GHSA-aaaa-aaaa-aaaa"]);
    expect(result.allowed[0]?.reason).toBe("dev only");
  });

  it("only blocks critical when the gate is critical", () => {
    const result = evaluate(advisories, "critical", []);
    expect(result.blocking.map((a) => a.id)).toEqual(["GHSA-aaaa-aaaa-aaaa"]);
    expect(result.other).toHaveLength(2);
  });
});

describe("parseAllowList", () => {
  it("accepts entries with an id and a reason", () => {
    expect(parseAllowList([{ id: "GHSA-1", reason: "why" }])).toEqual([
      { id: "GHSA-1", reason: "why" },
    ]);
  });

  it("rejects non-arrays and entries without a reason", () => {
    expect(() => parseAllowList({})).toThrow("JSON array");
    expect(() => parseAllowList([{ id: "GHSA-1", reason: " " }])).toThrow("entry 0");
    expect(() => parseAllowList([null])).toThrow("entry 0");
  });
});

describe("renderAuditSummary", () => {
  it("lists blocking advisories and escapes pipes in titles", () => {
    const evaluation = evaluate(extractAdvisories(report), "high", []);
    const text = renderAuditSummary(report, evaluation, "high");
    expect(text).toContain("**Blocking: 2**");
    expect(text).toContain("Bad \\| thing");
    expect(text).toContain("### Below the gate");
  });

  it("says nothing blocks when everything is allow-listed", () => {
    const evaluation = evaluate(extractAdvisories(report), "high", [
      { id: "GHSA-aaaa-aaaa-aaaa", reason: "r1" },
      { id: "GHSA-bbbb-bbbb-bbbb", reason: "r2" },
    ]);
    const text = renderAuditSummary(report, evaluation, "high");
    expect(text).toContain("**Blocking: none**");
    expect(text).toContain("### Allow-listed");
  });
});

describe("decideAudit", () => {
  const counts = { metadata: { vulnerabilities: { high: 1, total: 1 } } };

  it("errors on non-JSON output", () => {
    expect(decideAudit("<html>502</html>", "high", [])).toEqual({
      status: "error",
      message: "npm audit output is not valid JSON",
    });
  });

  it("errors on JSON that is not an object", () => {
    expect(decideAudit("[]", "high", []).status).toBe("error");
    expect(decideAudit("null", "high", []).status).toBe("error");
  });

  it("errors on an error body", () => {
    const decision = decideAudit(
      JSON.stringify({ error: { summary: "registry down" } }),
      "high",
      [],
    );
    expect(decision).toEqual({ status: "error", message: "npm audit failed: registry down" });
  });

  it("errors when counts are at the gate but an advisory has no url", () => {
    const text = JSON.stringify({
      ...counts,
      vulnerabilities: {
        a: { name: "a", severity: "high", via: [{ title: "x", severity: "high" }] },
      },
    });
    expect(decideAudit(text, "high", []).status).toBe("error");
  });

  it("errors when counts are at the gate but the severity is unknown", () => {
    const text = JSON.stringify({
      ...counts,
      vulnerabilities: {
        a: { name: "a", severity: "high", via: [{ url: "https://x/GHSA-1", severity: "bogus" }] },
      },
    });
    expect(decideAudit(text, "high", []).status).toBe("error");
  });

  it("does not error when only counts below the gate lack advisories", () => {
    const text = JSON.stringify({ metadata: { vulnerabilities: { low: 2, total: 2 } } });
    expect(decideAudit(text, "high", []).status).toBe("ok");
  });

  it("returns blocked or ok with the evaluation", () => {
    const text = JSON.stringify(report);
    expect(decideAudit(text, "high", []).status).toBe("blocked");
    const allowed = decideAudit(text, "high", [
      { id: "GHSA-aaaa-aaaa-aaaa", reason: "r" },
      { id: "GHSA-bbbb-bbbb-bbbb", reason: "r" },
    ]);
    expect(allowed.status).toBe("ok");
  });

  it("reports stale allow-list entries", () => {
    const decision = decideAudit(JSON.stringify(report), "high", [
      { id: "GHSA-gone", reason: "old" },
    ]);
    if (decision.status === "error") throw new Error("unexpected");
    expect(decision.evaluation.stale).toEqual([{ id: "GHSA-gone", reason: "old" }]);
    expect(renderAuditSummary(decision.report, decision.evaluation, "high")).toContain("GHSA-gone");
  });
});
