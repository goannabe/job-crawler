import { describe, expect, it } from "@jest/globals";
import { classifyJobUrl, isUnsupportedHost } from "./classify";

describe("classifyJobUrl", () => {
  it.each([
    ["https://boards.greenhouse.io/monzo/jobs/5551234", "monzo", "5551234"],
    ["https://job-boards.greenhouse.io/monzo/jobs/5551234?gh_src=abc", "monzo", "5551234"],
    ["https://boards.greenhouse.io/embed/job_app?for=monzo&token=5551234", "monzo", "5551234"],
    ["HTTPS://Boards.Greenhouse.IO/acme-co/jobs/42/", "acme-co", "42"],
  ])("recognises the Greenhouse URL %s", (url, board, jobId) => {
    expect(classifyJobUrl(url)).toEqual({ kind: "greenhouse", board, jobId });
  });

  it("treats Greenhouse board pages without a job id as generic", () => {
    expect(classifyJobUrl("https://boards.greenhouse.io/monzo")).toEqual({ kind: "generic" });
    expect(classifyJobUrl("https://boards.greenhouse.io/monzo/jobs/abc")).toEqual({
      kind: "generic",
    });
    expect(classifyJobUrl("https://boards.greenhouse.io/embed/job_app?for=monzo")).toEqual({
      kind: "generic",
    });
    expect(classifyJobUrl("https://boards.greenhouse.io/mon zo/jobs/1")).toEqual({
      kind: "generic",
    });
  });

  it("treats gh_jid links on company sites as generic pages", () => {
    expect(classifyJobUrl("https://example.com/careers?gh_jid=12345")).toEqual({ kind: "generic" });
  });

  it("recognises Lever URLs", () => {
    const id = "0f2c5b7e-8d1a-4c33-9a5b-2f6d1e0c9b11";
    expect(classifyJobUrl(`https://jobs.lever.co/octoenergy/${id}`)).toEqual({
      kind: "lever",
      site: "octoenergy",
      jobId: id,
      instance: "global",
    });
    expect(
      classifyJobUrl(`https://jobs.lever.co/octoenergy/${id}/apply?lever-source=x`),
    ).toMatchObject({
      kind: "lever",
      jobId: id,
    });
    expect(classifyJobUrl(`https://jobs.eu.lever.co/acme/${id}`)).toMatchObject({
      kind: "lever",
      instance: "eu",
    });
  });

  it("treats Lever company pages and short ids as generic", () => {
    expect(classifyJobUrl("https://jobs.lever.co/octoenergy")).toEqual({ kind: "generic" });
    expect(classifyJobUrl("https://jobs.lever.co/octoenergy/short")).toEqual({ kind: "generic" });
  });

  it.each([
    "https://www.linkedin.com/jobs/view/123456",
    "https://uk.linkedin.com/jobs/view/123456",
    "https://linkedin.com/jobs/view/1",
    "https://lnkd.in/abc",
    "https://uk.indeed.com/viewjob?jk=abc",
    "https://www.indeed.com/viewjob?jk=abc",
    "https://indeed.co.uk/viewjob?jk=abc",
    "https://www.indeed.co.uk/viewjob?jk=abc",
    "https://WWW.LINKEDIN.COM./jobs/1",
  ])("flags %s as unsupported", (url) => {
    expect(classifyJobUrl(url)).toEqual({ kind: "unsupported_site" });
  });

  it("does not flag look-alike hosts", () => {
    for (const url of [
      "https://notlinkedin.com/jobs",
      "https://linkedin.com.evil.example/jobs",
      "https://indeedfoo.com/jobs",
      "https://example.com/linkedin.com/jobs",
      "https://careers.example.com/jobs/1",
    ])
      expect(classifyJobUrl(url)).toEqual({ kind: "generic" });
  });

  it("falls back to generic for unparsable input", () => {
    expect(classifyJobUrl("not a url")).toEqual({ kind: "generic" });
  });

  it("exposes the host check", () => {
    expect(isUnsupportedHost("www.linkedin.com")).toBe(true);
    expect(isUnsupportedHost("example.com")).toBe(false);
  });
});
