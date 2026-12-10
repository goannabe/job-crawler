import { jobsDefaultProfile } from "./adapters/apify/profiles/jobs-default";
import type { SourceType } from "./types";

export interface SeedSource {
  key: string;
  name: string;
  type: SourceType;
  config: Record<string, unknown>;
  enabled: boolean;
}

export const SEED_SOURCES: SeedSource[] = [
  {
    key: "reed-software",
    name: "Reed – software engineer",
    type: "reed",
    config: {},
    enabled: true,
  },

  {
    key: "apify",
    name: jobsDefaultProfile.sourceName,
    type: "apify",
    config: {},
    enabled: true,
  },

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
