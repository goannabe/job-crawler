import { describe, expect, it } from "@jest/globals";
import {
  buildDedupeKey,
  detectRemote,
  normalizeCompany,
  normalizeDraft,
  normalizeEmployment,
  normalizeTitle,
  parseLocation,
  parseSalaryText,
} from "./index";
import { collapseWhitespace } from "./text";

describe("normalizeTitle", () => {
  it("expands abbreviations and unifies spellings", () => {
    expect(normalizeTitle("Sr. Back-End Engineer")).toBe("senior backend engineer");
    expect(normalizeTitle("Senior Backend Engineer")).toBe("senior backend engineer");
  });
  it("drops location / work-mode / salary suffixes", () => {
    expect(normalizeTitle("Senior Backend Engineer - London / Hybrid")).toBe(
      "senior backend engineer",
    );
    expect(normalizeTitle("Full Stack Developer (Hybrid) | Remote")).toBe("fullstack developer");
    expect(normalizeTitle("Data Engineer - £60k - £70k")).toBe("data engineer");
    expect(normalizeTitle("Internal Comms Specialist (18 month FTC)")).toBe(
      "internal comms specialist",
    );
    expect(normalizeTitle("Software Engineer (m/f/d)")).toBe("software engineer");
  });
  it("keeps meaningful bracketed qualifiers so different roles don't merge", () => {
    expect(normalizeTitle("Staff Product Designer (Motion)")).not.toBe(
      normalizeTitle("Staff Product Designer (Retail)"),
    );
    expect(normalizeTitle("Full Stack Developer (Python)")).toBe("fullstack developer python");
  });
  it("keeps meaningful segments", () => {
    expect(normalizeTitle("Engineering Manager - Payments")).toBe("engineering manager payments");
  });
});

describe("normalizeCompany", () => {
  it("strips legal suffixes and articles", () => {
    expect(normalizeCompany("Monzo Bank Ltd.")).toBe("monzo bank");
    expect(normalizeCompany("The Hut Group PLC")).toBe("hut group");
    expect(normalizeCompany("Marks & Spencer")).toBe("marks and spencer");
  });
});

describe("location", () => {
  it("parses city and region", () => {
    expect(parseLocation("Holborn, Central London")).toStrictEqual({
      city: "London",
      region: "London",
      postcodeArea: null,
    });
    expect(parseLocation("Manchester M1 1AE")).toStrictEqual({
      city: "Manchester",
      region: "North West",
      postcodeArea: "M1",
    });
  });
});

describe("parseSalaryText", () => {
  it("parses annual ranges with k", () => {
    expect(parseSalaryText("Salary: £45k - £55k per annum + benefits")?.period).toStrictEqual(
      "year",
    );
    const s = parseSalaryText("£45-55k");
    expect(s?.min).toBe(45000);
    expect(s?.max).toBe(55000);
  });
  it("parses day rates", () => {
    const s = parseSalaryText("Contract, £500 - £600 per day, outside IR35");
    expect(s?.period).toBe("day");
    expect(s?.min).toBe(500);
  });
  it("ignores implausible amounts", () => {
    expect(parseSalaryText("We raised £2,000,000,000 last year")).toBe(null);
    expect(parseSalaryText("£500 learning budget")).toBe(null);
  });
});

describe("misc fields", () => {
  it("detects remote and employment type", () => {
    expect(detectRemote(null, "London; Remote (UK)")).toBe("remote");
    expect(detectRemote(null, "London - Hybrid")).toBe("hybrid");
    expect(detectRemote("onsite", "Remote")).toBe("onsite");
    expect(normalizeEmployment("Full-time")).toBe("full_time");
    expect(normalizeEmployment("permanent full_time")).toBe("full_time");
    expect(normalizeEmployment("contract full_time")).toBe("contract");
  });
});

describe("dedupe key", () => {
  it("matches the same job from two different sources", () => {
    const a = normalizeDraft({
      sourceJobId: "1",
      url: "https://a",
      title: "Sr. Backend Engineer - London",
      company: "Monzo Bank Ltd",
      locationRaw: "London, UK",
    });
    const b = normalizeDraft({
      sourceJobId: "xyz",
      url: "https://b",
      title: "Senior Back-end Engineer (Hybrid)",
      company: "Monzo Bank",
      locationRaw: "Central London",
    });
    expect(a.dedupeKey).toBe(b.dedupeKey);
    expect(a.dedupeKey).toBe("monzo bank|senior backend engineer|london");
  });
  it("keeps different cities apart", () => {
    const base = {
      companyNormalized: "acme",
      titleNormalized: "engineer",
      region: null,
      remote: "onsite" as const,
    };
    expect(buildDedupeKey({ ...base, city: "London" })).not.toBe(
      buildDedupeKey({ ...base, city: "Leeds" }),
    );
  });
});

describe("role category", () => {
  const draft = (title: string) =>
    normalizeDraft({ sourceJobId: "1", url: "https://a", title, company: "Acme" });

  it("is set from the title during normalisation", () => {
    expect(draft("Sr. Back-End Engineer - London").roleCategory).toBe("software_engineering");
    expect(draft("Sales Engineer (Hybrid)").roleCategory).toBe("other");
  });

  it("is the same for every title that shares a dedupe key", () => {
    const a = draft("Sr. Backend Engineer - London");
    const b = draft("Senior Back-end Engineer (Hybrid)");
    expect(a.dedupeKey).toBe(b.dedupeKey);
    expect(a.roleCategory).toBe(b.roleCategory);
  });
});

describe("collapseWhitespace", () => {
  it("treats non-breaking spaces as whitespace", () => {
    expect(collapseWhitespace("Senior\u00a0\u00a0Engineer \u00a0 London")).toBe(
      "Senior Engineer London",
    );
  });
});
