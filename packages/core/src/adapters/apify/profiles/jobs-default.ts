import type { RemoteType } from "../../../types";
import type { ApifyProfile } from "./types";

interface Item {
  id?: string | number;
  link?: string;
  title?: string;
  companyName?: string;
  location?: string;
  salaryInfo?: string | string[] | null;
  salary?: string | string[] | null;
  descriptionText?: string;
  postedAt?: string;
  employmentType?: string;
  seniorityLevel?: string;
  workplaceTypes?: string | string[] | null;
  applyUrl?: string;
}

function remoteFrom(types: Item["workplaceTypes"]): RemoteType | null {
  const list = (Array.isArray(types) ? types : types ? [types] : []).map((t) => t.toLowerCase());
  if (list.some((t) => t.includes("hybrid"))) return "hybrid";
  if (list.some((t) => t.includes("remote"))) return "remote";
  if (list.some((t) => t.includes("on-site") || t.includes("onsite") || t.includes("on site")))
    return "onsite";
  return null;
}

function salaryText(info: Item["salaryInfo"]): string | null {
  const text = Array.isArray(info) ? info.filter(Boolean).join(" - ") : (info ?? "");
  return text.trim() || null;
}

function parseDate(value?: string): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export const jobsDefaultProfile: ApifyProfile = {
  id: "jobs-default",
  actorIds: ["curious_coder/linkedin-jobs-scraper", "curious_coder~linkedin-jobs-scraper"],
  sourceName: "Apify",
  keptFields: [
    "id",
    "link",
    "title",
    "companyName",
    "location",
    "salaryInfo",
    "salary",
    "descriptionText",
    "postedAt",
    "employmentType",
    "seniorityLevel",
    "workplaceTypes",
    "applyUrl",
  ],
  personalFields: [
    "jobPosterName",
    "jobPosterTitle",
    "jobPosterPhoto",
    "jobPosterProfileUrl",
    "posterName",
    "posterTitle",
    "posterPhoto",
    "posterProfileUrl",
    "recruiterName",
    "recruiterProfileUrl",
    "hiringManager",
  ],

  buildInput: ({ keywords, location, datePostedWindow, limit }) => ({
    keywords,
    location,
    datePosted: datePostedWindow,
    limitPerSource: limit,
    scrapeCompany: false,
  }),

  toDraft(payload) {
    const item = payload as Item;
    if (item?.id == null) return null;
    const url = item.link || item.applyUrl;
    if (!url || !item.title) return null;
    return {
      sourceJobId: String(item.id),
      url,
      title: item.title,
      company: item.companyName || "Unknown",
      locationRaw: item.location ?? null,
      remote: remoteFrom(item.workplaceTypes),
      employmentRaw: item.employmentType ?? null,
      salary: { raw: salaryText(item.salary) ?? salaryText(item.salaryInfo) },
      descriptionText: item.descriptionText || null,
      postedAt: parseDate(item.postedAt),
    };
  },
};
