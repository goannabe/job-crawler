import { describe, expect, it } from "@jest/globals";
import {
  buildDetailsPatch,
  detailsFromJob,
  emptyJobForm,
  firstErrorField,
  formFromPreview,
  hasChanges,
  isJobFormDirty,
  isEditableOrigin,
  originLabel,
  previewFailureMessage,
  safeLinkHref,
  validateImportUrl,
  validateJobForm,
  type PanelJob,
} from "./job-form";
import { nextTrapIndex } from "./focus-trap";

const filled = (over: Partial<ReturnType<typeof emptyJobForm>> = {}) => ({
  ...emptyJobForm(),
  title: "Backend Engineer",
  company: "Acme",
  ...over,
});

describe("validateImportUrl", () => {
  it("accepts http and https links and returns the canonical form", () => {
    expect(validateImportUrl(" https://boards.greenhouse.io/acme/jobs/1 ")).toEqual({
      ok: true,
      url: "https://boards.greenhouse.io/acme/jobs/1",
    });
    expect(validateImportUrl("http://example.com")).toEqual({
      ok: true,
      url: "http://example.com/",
    });
  });

  it("explains what is wrong", () => {
    expect(validateImportUrl("   ")).toEqual({
      ok: false,
      message: "Paste the link to a job posting.",
    });
    for (const bad of [
      "example.com/jobs",
      "javascript:alert(1)",
      "ftp://x.com/a",
      "https://u:p@x.com/",
    ])
      expect(validateImportUrl(bad)).toEqual({
        ok: false,
        message: "Enter a web address starting with http:// or https://.",
      });
  });
});

describe("previewFailureMessage", () => {
  it("uses the wording for blocked sites", () => {
    expect(previewFailureMessage("unsupported_site")).toBe(
      "This site doesn't allow reading job pages, so enter the details below.",
    );
  });

  it("has a message for every reason and a fallback", () => {
    for (const reason of [
      "invalid_url",
      "blocked_url",
      "not_found",
      "timeout",
      "too_large",
      "unsupported_content",
      "multiple_jobs",
      "no_job_found",
      "fetch_failed",
      "something_new",
    ])
      expect(previewFailureMessage(reason)).toMatch(/\.$/);
    expect(previewFailureMessage("something_new")).toBe(previewFailureMessage("fetch_failed"));
  });
});

describe("formFromPreview", () => {
  it("fills the form from a preview and starts in Saved", () => {
    expect(
      formFromPreview({
        title: "Dev",
        company: "Acme",
        location: null,
        url: "https://example.com/1",
        salaryText: "£50k",
        descriptionSnippet: "Build.",
      }),
    ).toEqual({
      title: "Dev",
      company: "Acme",
      location: "",
      url: "https://example.com/1",
      salaryText: "£50k",
      status: "saved",
      appliedAt: "",
      notes: "",
    });
  });

  it("keeps the typed URL in an empty form", () => {
    expect(emptyJobForm("https://x.com/")).toMatchObject({
      url: "https://x.com/",
      title: "",
      status: "saved",
    });
  });
});

describe("validateJobForm", () => {
  it("builds a payload with only the filled optional fields", () => {
    expect(validateJobForm(filled(), "manual")).toEqual({
      ok: true,
      payload: { title: "Backend Engineer", company: "Acme", status: "saved", origin: "manual" },
    });
    const full = validateJobForm(
      filled({
        title: "  Dev ",
        location: " Leeds ",
        url: "https://example.com/a",
        salaryText: "£50k",
        status: "applied",
        appliedAt: "2026-12-01",
        notes: "call Sam",
      }),
      "imported",
    );
    expect(full).toEqual({
      ok: true,
      payload: {
        title: "Dev",
        company: "Acme",
        location: "Leeds",
        url: "https://example.com/a",
        salaryText: "£50k",
        status: "applied",
        appliedAt: "2026-12-01",
        notes: "call Sam",
        origin: "imported",
      },
    });
  });

  it("requires a title and company", () => {
    const out = validateJobForm(filled({ title: "  ", company: "" }), "manual");
    expect(out).toEqual({
      ok: false,
      errors: { title: "Enter the job title.", company: "Enter the company." },
    });
  });

  it("rejects unsafe or malformed links and dates", () => {
    const out = validateJobForm(
      filled({ url: "javascript:alert(1)", appliedAt: "2026-02-30" }),
      "manual",
    );
    expect(out).toMatchObject({
      ok: false,
      errors: { url: expect.stringContaining("http"), appliedAt: "Enter a valid date." },
    });
  });

  it("enforces the length limits", () => {
    const out = validateJobForm(
      filled({ title: "x".repeat(201), salaryText: "y".repeat(201), notes: "n".repeat(2001) }),
      "manual",
    );
    expect(out).toMatchObject({
      ok: false,
      errors: {
        title: "Use 200 characters or fewer.",
        salaryText: "Use 200 characters or fewer.",
        notes: "Use 2000 characters or fewer.",
      },
    });
  });

  it("reports the first invalid field in form order", () => {
    expect(firstErrorField({ company: "x", url: "y" })).toBe("company");
    expect(firstErrorField({})).toBeNull();
  });
});

const manualJob: PanelJob = {
  origin: "manual",
  title: "Backend Engineer",
  company: "Acme",
  location: "Leeds",
  url: "https://example.com/a",
  salaryText: "£50k",
  appliedAt: null,
  notes: null,
};

describe("buildDetailsPatch", () => {
  it("sends nothing when nothing changed", () => {
    const out = buildDetailsPatch(manualJob, detailsFromJob(manualJob));
    expect(out).toEqual({ ok: true, patch: {} });
    expect(hasChanges(out)).toBe(false);
  });

  it("sends only changed fields, clearing blanks to null", () => {
    const draft = {
      ...detailsFromJob(manualJob),
      title: " Staff Engineer ",
      location: "",
      url: "",
      appliedAt: "2026-12-02",
      notes: "hi",
    };
    const out = buildDetailsPatch(manualJob, draft);
    expect(out).toEqual({
      ok: true,
      patch: {
        title: "Staff Engineer",
        location: null,
        url: null,
        appliedAt: "2026-12-02",
        notes: "hi",
      },
    });
    expect(hasChanges(out)).toBe(true);
  });

  it("clears the date applied", () => {
    const job = { ...manualJob, appliedAt: "2026-12-01" };
    expect(buildDetailsPatch(job, { ...detailsFromJob(job), appliedAt: "" })).toEqual({
      ok: true,
      patch: { appliedAt: null },
    });
  });

  it("only offers notes and date applied for crawled jobs", () => {
    const crawled: PanelJob = { ...manualJob, origin: "crawled", url: null, salaryText: null };
    expect(isEditableOrigin("crawled")).toBe(false);
    const out = buildDetailsPatch(crawled, {
      ...detailsFromJob(crawled),
      title: "Hacked",
      company: "Hacked",
      salaryText: "£1m",
      appliedAt: "2026-12-03",
      notes: "n",
    });
    expect(out).toEqual({ ok: true, patch: { appliedAt: "2026-12-03", notes: "n" } });
  });

  it("reports invalid fields and flags them as changes so closing does not discard them", () => {
    const out = buildDetailsPatch(manualJob, {
      ...detailsFromJob(manualJob),
      title: " ",
      company: "",
      url: "ftp://x.com/",
      appliedAt: "nope",
    });
    expect(out).toMatchObject({
      ok: false,
      errors: {
        title: "Enter the job title.",
        company: "Enter the company.",
        url: expect.stringContaining("http"),
        appliedAt: "Enter a valid date.",
      },
    });
    expect(hasChanges(out)).toBe(true);
  });

  it("does not resend a link that only differs by canonical form", () => {
    const job = { ...manualJob, url: "https://example.com/" };
    expect(buildDetailsPatch(job, { ...detailsFromJob(job), url: "https://example.com" })).toEqual({
      ok: true,
      patch: {},
    });
  });
});

describe("isJobFormDirty", () => {
  it("is false for an untouched form and true after any field changes", () => {
    const initial = formFromPreview({
      title: "Dev",
      company: "Acme",
      location: null,
      url: "https://example.com/1",
      salaryText: null,
      descriptionSnippet: null,
    });
    expect(isJobFormDirty(initial, { ...initial })).toBe(false);
    for (const change of [
      { title: "Dev 2" },
      { company: "" },
      { location: "x" },
      { url: "" },
      { salaryText: "1" },
      { status: "applied" as const },
      { appliedAt: "2026-12-01" },
      { notes: "n" },
    ])
      expect(isJobFormDirty(initial, { ...initial, ...change })).toBe(true);
  });

  it("treats an empty form as clean", () => {
    expect(isJobFormDirty(emptyJobForm(), emptyJobForm())).toBe(false);
    expect(isJobFormDirty(emptyJobForm("https://x.com/"), emptyJobForm("https://x.com/"))).toBe(
      false,
    );
  });
});

describe("small helpers", () => {
  it("labels non-crawled origins", () => {
    expect(originLabel("manual")).toBe("Added by you");
    expect(originLabel("imported")).toBe("Imported");
    expect(originLabel("crawled")).toBeNull();
  });

  it("only links to http and https URLs", () => {
    expect(safeLinkHref("https://example.com/a")).toBe("https://example.com/a");
    expect(safeLinkHref("javascript:alert(1)")).toBeNull();
    expect(safeLinkHref(null)).toBeNull();
  });
});

describe("nextTrapIndex", () => {
  it("wraps focus at both ends and leaves the middle alone", () => {
    expect(nextTrapIndex(4, 3, false)).toBe(0);
    expect(nextTrapIndex(4, 0, true)).toBe(3);
    expect(nextTrapIndex(4, 1, false)).toBeNull();
    expect(nextTrapIndex(4, 2, true)).toBeNull();
  });

  it("pulls focus back in when it is outside", () => {
    expect(nextTrapIndex(4, -1, false)).toBe(0);
    expect(nextTrapIndex(4, -1, true)).toBe(3);
  });

  it("does nothing without focusable elements", () => {
    expect(nextTrapIndex(0, -1, false)).toBeNull();
  });
});
