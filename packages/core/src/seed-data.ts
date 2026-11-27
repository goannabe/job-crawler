import type { SourceType } from "./types";

export interface SeedSource {
  key: string;
  name: string;
  type: SourceType;
  config: Record<string, unknown>;
  enabled: boolean;
}

/**
 * Default sources. Greenhouse/Lever boards were verified (Nov 2026) to exist and list UK roles.
 * Companies change ATS providers over time, so a board returning 404/0 jobs just means "remove or update it".
 * Watch out for name clashes: e.g. the "wise" and "cleo" Greenhouse boards belong to unrelated US companies.
 */
export const SEED_SOURCES: SeedSource[] = [
  // --- Official APIs (need free keys) ---
  {
    key: "adzuna-it",
    name: "Adzuna – IT jobs",
    type: "adzuna",
    config: { what: "", category: "it-jobs", maxDaysOld: 7, maxPages: 5, resultsPerPage: 50 },
    enabled: true,
  },
  {
    key: "reed-software",
    name: "Reed – software engineer",
    type: "reed",
    config: { keywords: "software engineer", maxResults: 500 },
    enabled: true,
  },

  // --- Public ATS boards (no key) ---
  {
    key: "greenhouse-monzo",
    name: "Monzo (Greenhouse)",
    type: "greenhouse",
    config: { boardToken: "monzo", companyName: "Monzo" },
    enabled: true,
  },
  {
    key: "greenhouse-gocardless",
    name: "GoCardless (Greenhouse)",
    type: "greenhouse",
    config: { boardToken: "gocardless", companyName: "GoCardless" },
    enabled: true,
  },
  {
    key: "greenhouse-deliveroo",
    name: "Deliveroo (Greenhouse)",
    type: "greenhouse",
    config: { boardToken: "deliveroo", companyName: "Deliveroo" },
    enabled: true,
  },
  {
    key: "greenhouse-tide",
    name: "Tide (Greenhouse)",
    type: "greenhouse",
    config: { boardToken: "tide", companyName: "Tide" },
    enabled: true,
  },
  {
    key: "lever-octopus",
    name: "Octopus Energy (Lever)",
    type: "lever",
    config: { site: "octoenergy", companyName: "Octopus Energy" },
    enabled: true,
  },
  {
    key: "lever-spotify",
    name: "Spotify (Lever)",
    type: "lever",
    config: { site: "spotify", companyName: "Spotify" },
    enabled: true,
  },
  {
    key: "lever-palantir",
    name: "Palantir (Lever)",
    type: "lever",
    config: { site: "palantir", companyName: "Palantir" },
    enabled: true,
  },
];
