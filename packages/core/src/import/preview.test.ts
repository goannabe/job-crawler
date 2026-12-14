import { describe, expect, it, jest } from "@jest/globals";
import { previewJobFromUrl, type Fetcher } from "./preview";
import { SafeFetchError, type SafeFetchResult } from "./safe-fetch";

const UA = "TestAgent/1.0";

const page = (body: string, url = "https://careers.example.com/jobs/1"): SafeFetchResult => ({
  url,
  status: 200,
  contentType: "text/html",
  body,
});

const json = (value: unknown): SafeFetchResult => ({
  url: "https://api.example",
  status: 200,
  contentType: "application/json",
  body: JSON.stringify(value),
});

function fetcherOf(result: SafeFetchResult | Error) {
  return jest.fn<Fetcher>(async () => {
    if (result instanceof Error) throw result;
    return result;
  });
}

const posting = (over: Record<string, unknown> = {}) => ({
  "@context": "https://schema.org",
  "@type": "JobPosting",
  title: "Senior Backend Engineer",
  url: "https://careers.example.com/jobs/1",
  hiringOrganization: { "@type": "Organization", name: "Acme Ltd" },
  jobLocation: {
    "@type": "Place",
    address: { "@type": "PostalAddress", addressLocality: "Leeds", addressCountry: "GB" },
  },
  baseSalary: {
    "@type": "MonetaryAmount",
    currency: "GBP",
    value: { "@type": "QuantitativeValue", minValue: 60000, maxValue: 75000, unitText: "YEAR" },
  },
  description: "<p>Build <b>things</b> &amp; ship them.</p>",
  ...over,
});

const ld = (...postings: unknown[]) =>
  `<html><head>${postings
    .map((p) => `<script type="application/ld+json">${JSON.stringify(p)}</script>`)
    .join("")}</head></html>`;

describe("previewJobFromUrl: validation and unsupported sites", () => {
  it("rejects input that is not an http(s) URL without fetching", async () => {
    const fetcher = fetcherOf(page(""));
    for (const url of [
      "",
      "nope",
      "javascript:alert(1)",
      "ftp://example.com/x",
      "https://u:p@example.com/",
    ])
      expect(await previewJobFromUrl(url, { fetcher, userAgent: UA })).toEqual({
        ok: false,
        reason: "invalid_url",
      });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("does not fetch LinkedIn or Indeed", async () => {
    const fetcher = fetcherOf(page(""));
    for (const url of [
      "https://www.linkedin.com/jobs/view/1",
      "https://uk.indeed.com/viewjob?jk=1",
    ])
      expect(await previewJobFromUrl(url, { fetcher, userAgent: UA })).toEqual({
        ok: false,
        reason: "unsupported_site",
      });
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("previewJobFromUrl: JSON-LD pages", () => {
  it("extracts a JobPosting", async () => {
    const fetcher = fetcherOf(page(ld(posting())));
    const out = await previewJobFromUrl("https://careers.example.com/jobs/1", {
      fetcher,
      userAgent: UA,
    });
    expect(out).toEqual({
      ok: true,
      job: {
        title: "Senior Backend Engineer",
        company: "Acme Ltd",
        location: "Leeds",
        url: "https://careers.example.com/jobs/1",
        salaryText: "£60,000 - £75,000 a year",
        descriptionSnippet: "Build things & ship them.",
      },
    });
    expect(fetcher).toHaveBeenCalledWith("https://careers.example.com/jobs/1", {
      userAgent: UA,
      accept: "html",
    });
  });

  it("uses the final URL after redirects, not the posting's own url field", async () => {
    const fetcher = fetcherOf(
      page(ld(posting({ url: "javascript:alert(1)" })), "https://careers.example.com/final"),
    );
    const out = await previewJobFromUrl("https://short.example.com/x", { fetcher, userAgent: UA });
    expect(out).toMatchObject({ ok: true, job: { url: "https://careers.example.com/final" } });
  });

  it("finds a posting inside @graph", async () => {
    const fetcher = fetcherOf(
      page(
        ld({
          "@context": "https://schema.org",
          "@graph": [{ "@type": "Organization", name: "x" }, posting()],
        }),
      ),
    );
    expect(
      await previewJobFromUrl("https://careers.example.com/jobs/1", { fetcher, userAgent: UA }),
    ).toMatchObject({
      ok: true,
      job: { title: "Senior Backend Engineer" },
    });
  });

  it("falls back to the host name when the company is missing", async () => {
    const fetcher = fetcherOf(page(ld(posting({ hiringOrganization: undefined }))));
    expect(
      await previewJobFromUrl("https://careers.example.com/jobs/1", { fetcher, userAgent: UA }),
    ).toMatchObject({
      ok: true,
      job: { company: "careers.example.com" },
    });
  });

  it("picks the posting that matches the page URL on a listing page", async () => {
    const other = posting({ title: "Designer", url: "https://careers.example.com/jobs/2" });
    const fetcher = fetcherOf(page(ld(other, posting())));
    expect(
      await previewJobFromUrl("https://careers.example.com/jobs/1", { fetcher, userAgent: UA }),
    ).toMatchObject({
      ok: true,
      job: { title: "Senior Backend Engineer" },
    });
  });

  it("refuses to guess between several postings", async () => {
    const fetcher = fetcherOf(
      page(
        ld(
          posting({ url: "https://careers.example.com/jobs/8" }),
          posting({ title: "Designer", url: "https://careers.example.com/jobs/9" }),
        ),
      ),
    );
    expect(
      await previewJobFromUrl("https://careers.example.com/jobs", { fetcher, userAgent: UA }),
    ).toEqual({
      ok: false,
      reason: "multiple_jobs",
    });
  });

  it("reports pages without a posting", async () => {
    const fetcher = fetcherOf(page("<html><body>Hello</body></html>"));
    expect(await previewJobFromUrl("https://example.com/", { fetcher, userAgent: UA })).toEqual({
      ok: false,
      reason: "no_job_found",
    });
    const untitled = fetcherOf(page(ld(posting({ title: "  " }))));
    expect(
      await previewJobFromUrl("https://example.com/", { fetcher: untitled, userAgent: UA }),
    ).toEqual({
      ok: false,
      reason: "no_job_found",
    });
  });

  it("truncates long fields and strips control characters", async () => {
    const fetcher = fetcherOf(
      page(ld(posting({ title: `Dev\u0000\n${"x".repeat(500)}`, description: "d".repeat(2000) }))),
    );
    const out = await previewJobFromUrl("https://careers.example.com/jobs/1", {
      fetcher,
      userAgent: UA,
    });
    if (!out.ok) throw new Error("expected a preview");
    expect(out.job.title.length).toBeLessThanOrEqual(200);
    expect([...out.job.title].some((c) => c.charCodeAt(0) < 0x20)).toBe(false);
    expect(out.job.title.startsWith("Dev x")).toBe(true);
    expect(out.job.descriptionSnippet!.length).toBeLessThanOrEqual(400);
  });
});

describe("previewJobFromUrl: Greenhouse and Lever", () => {
  it("calls the Greenhouse job API and maps the answer", async () => {
    const fetcher = fetcherOf(
      json({
        id: 5551234,
        title: "Staff Engineer",
        company_name: "Monzo",
        absolute_url: "https://boards.greenhouse.io/monzo/jobs/5551234",
        location: { name: "London, UK" },
        content: "&lt;p&gt;Join us &amp;amp; build.&lt;/p&gt;",
      }),
    );
    const out = await previewJobFromUrl(
      "https://boards.greenhouse.io/monzo/jobs/5551234?gh_src=x",
      {
        fetcher,
        userAgent: UA,
      },
    );
    expect(fetcher).toHaveBeenCalledWith(
      "https://boards-api.greenhouse.io/v1/boards/monzo/jobs/5551234",
      { userAgent: UA, accept: "json" },
    );
    expect(out).toEqual({
      ok: true,
      job: {
        title: "Staff Engineer",
        company: "Monzo",
        location: "London, UK",
        url: "https://boards.greenhouse.io/monzo/jobs/5551234?gh_src=x",
        salaryText: null,
        descriptionSnippet: "Join us & build.",
      },
    });
  });

  it("uses the board token when Greenhouse gives no company name", async () => {
    const fetcher = fetcherOf(json({ id: 1, title: "Dev", absolute_url: "https://x" }));
    expect(
      await previewJobFromUrl("https://job-boards.greenhouse.io/acme/jobs/1", {
        fetcher,
        userAgent: UA,
      }),
    ).toMatchObject({ ok: true, job: { company: "acme", location: null } });
  });

  it("calls the Lever postings API, including the salary range", async () => {
    const id = "0f2c5b7e-8d1a-4c33-9a5b-2f6d1e0c9b11";
    const fetcher = fetcherOf(
      json({
        id,
        text: "Backend Engineer",
        hostedUrl: `https://jobs.lever.co/octoenergy/${id}`,
        categories: { location: "London" },
        descriptionPlain: "Do great work.",
        salaryRange: { min: 70000, max: 90000, currency: "GBP", interval: "per-year-salary" },
      }),
    );
    const out = await previewJobFromUrl(`https://jobs.lever.co/octoenergy/${id}`, {
      fetcher,
      userAgent: UA,
    });
    expect(fetcher).toHaveBeenCalledWith(`https://api.lever.co/v0/postings/octoenergy/${id}`, {
      userAgent: UA,
      accept: "json",
    });
    expect(out).toMatchObject({
      ok: true,
      job: {
        title: "Backend Engineer",
        company: "octoenergy",
        location: "London",
        salaryText: "£70,000 - £90,000 a year",
        descriptionSnippet: "Do great work.",
      },
    });
  });

  it("uses the EU Lever API for EU links", async () => {
    const id = "0f2c5b7e-8d1a-4c33-9a5b-2f6d1e0c9b11";
    const fetcher = fetcherOf(json({ id, text: "Dev", hostedUrl: "https://x" }));
    await previewJobFromUrl(`https://jobs.eu.lever.co/acme/${id}`, { fetcher, userAgent: UA });
    expect(fetcher.mock.calls[0]![0]).toBe(`https://api.eu.lever.co/v0/postings/acme/${id}`);
  });

  it("reports unexpected API answers", async () => {
    for (const body of [[], null, "text", { id: 1 }]) {
      const fetcher = fetcherOf(json(body));
      expect(
        await previewJobFromUrl("https://boards.greenhouse.io/acme/jobs/1", {
          fetcher,
          userAgent: UA,
        }),
      ).toEqual({ ok: false, reason: "no_job_found" });
    }
  });
});

describe("previewJobFromUrl: failures", () => {
  const cases: [SafeFetchError, string][] = [
    [new SafeFetchError("blocked", "x"), "blocked_url"],
    [new SafeFetchError("timeout", "x"), "timeout"],
    [new SafeFetchError("too_large", "x"), "too_large"],
    [new SafeFetchError("bad_content_type", "x"), "unsupported_content"],
    [new SafeFetchError("http_error", "x", 404), "not_found"],
    [new SafeFetchError("http_error", "x", 410), "not_found"],
    [new SafeFetchError("http_error", "x", 403), "fetch_failed"],
    [new SafeFetchError("network", "x"), "fetch_failed"],
    [new SafeFetchError("too_many_redirects", "x"), "fetch_failed"],
  ];

  it.each(cases)("maps %s to %s", async (error, reason) => {
    expect(
      await previewJobFromUrl("https://careers.example.com/jobs/1", {
        fetcher: fetcherOf(error),
        userAgent: UA,
      }),
    ).toEqual({ ok: false, reason });
  });

  it("maps unexpected errors to fetch_failed", async () => {
    expect(
      await previewJobFromUrl("https://careers.example.com/jobs/1", {
        fetcher: fetcherOf(new Error("boom")),
        userAgent: UA,
      }),
    ).toEqual({ ok: false, reason: "fetch_failed" });
  });

  it("treats an HTML answer from a JSON API as a failure", async () => {
    const fetcher = fetcherOf(page("<html></html>"));
    expect(
      await previewJobFromUrl("https://boards.greenhouse.io/acme/jobs/1", {
        fetcher,
        userAgent: UA,
      }),
    ).toEqual({ ok: false, reason: "unsupported_content" });
  });
});
