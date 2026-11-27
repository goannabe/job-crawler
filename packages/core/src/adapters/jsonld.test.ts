import { describe, expect, it } from "@jest/globals";
import { normalizeDraft } from "../normalize";
import { extractJobPostings, jsonLdAdapter } from "./jsonld";

const PAGE = `<!doctype html><html><head>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"Acme"}</script>
<script type="application/ld+json">
{"@context":"https://schema.org","@graph":[{
  "@type":"JobPosting",
  "title":"Senior Backend Engineer",
  "identifier":{"@type":"PropertyValue","value":"ACME-123"},
  "url":"https://acme.example/careers/acme-123",
  "datePosted":"2026-11-01",
  "employmentType":"FULL_TIME",
  "hiringOrganization":{"@type":"Organization","name":"Acme Ltd"},
  "jobLocation":{"@type":"Place","address":{"@type":"PostalAddress","addressLocality":"Leeds","postalCode":"LS1 4AP","addressCountry":"GB"}},
  "baseSalary":{"@type":"MonetaryAmount","currency":"GBP","value":{"@type":"QuantitativeValue","minValue":60000,"maxValue":75000,"unitText":"YEAR"}},
  "description":"<p>Build <b>things</b>.</p>"
}]}
</script>
<script type="application/ld+json">{ not valid json </script>
</head><body></body></html>`;

describe("JSON-LD adapter", () => {
  it("finds JobPostings inside @graph and ignores other/invalid blocks", () => {
    const postings = extractJobPostings(PAGE);
    expect(postings.length).toBe(1);
    expect(postings[0]!.title).toBe("Senior Backend Engineer");
  });

  it("maps schema.org fields onto the canonical job", () => {
    const [posting] = extractJobPostings(PAGE);
    const config = jsonLdAdapter.configSchema.parse({
      startUrls: ["https://acme.example/careers"],
    });
    const draft = jsonLdAdapter.toDraft(
      { pageUrl: "https://acme.example/careers", posting },
      config,
    );
    expect(draft).toBeTruthy();
    const job = normalizeDraft(draft!);
    expect(job.sourceJobId).toBe("ACME-123");
    expect(job.company).toBe("Acme Ltd");
    expect(job.city).toBe("Leeds");
    expect(job.postcodeArea).toBe("LS1");
    expect(job.salaryAnnualMin).toBe(60000);
    expect(job.employmentType).toBe("full_time");
    expect(job.description).toBe("Build things.");
    expect(job.dedupeKey).toBe("acme|senior backend engineer|leeds");
  });
});
