import { jobsDefaultProfile } from "./adapters/apify/profiles/jobs-default";
import type { SourceType } from "./types";

export interface SeedSource {
  key: string;
  name: string;
  type: SourceType;
  config: Record<string, unknown>;
  enabled: boolean;
  publicVisible: boolean;
}

export const SEED_SOURCES: SeedSource[] = [
  {
    key: "reed-software",
    name: "Reed – software engineer",
    type: "reed",
    config: {},
    enabled: true,
    publicVisible: true,
  },

  {
    key: "apify",
    name: jobsDefaultProfile.sourceName,
    type: "apify",
    config: {},
    enabled: true,
    publicVisible: false,
  },

  {
    key: "greenhouse-monzo",
    name: "Monzo (Greenhouse)",
    type: "greenhouse",
    config: { boardToken: "monzo", companyName: "Monzo" },
    enabled: true,
    publicVisible: true,
  },
  {
    key: "greenhouse-gocardless",
    name: "GoCardless (Greenhouse)",
    type: "greenhouse",
    config: { boardToken: "gocardless", companyName: "GoCardless" },
    enabled: true,
    publicVisible: true,
  },
  {
    key: "greenhouse-deliveroo",
    name: "Deliveroo (Greenhouse)",
    type: "greenhouse",
    config: { boardToken: "deliveroo", companyName: "Deliveroo" },
    enabled: true,
    publicVisible: true,
  },
  {
    key: "greenhouse-tide",
    name: "Tide (Greenhouse)",
    type: "greenhouse",
    config: { boardToken: "tide", companyName: "Tide" },
    enabled: true,
    publicVisible: true,
  },
  {
    key: "lever-octopus",
    name: "Octopus Energy (Lever)",
    type: "lever",
    config: { site: "octoenergy", companyName: "Octopus Energy" },
    enabled: true,
    publicVisible: true,
  },
  {
    key: "lever-spotify",
    name: "Spotify (Lever)",
    type: "lever",
    config: { site: "spotify", companyName: "Spotify" },
    enabled: true,
    publicVisible: true,
  },
  {
    key: "lever-palantir",
    name: "Palantir (Lever)",
    type: "lever",
    config: { site: "palantir", companyName: "Palantir" },
    enabled: true,
    publicVisible: true,
  },
];
