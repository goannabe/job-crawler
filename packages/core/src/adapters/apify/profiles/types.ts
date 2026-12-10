import type { JobDraft } from "../../../types";

export type DatePostedWindow = "past24Hours" | "pastWeek" | "pastMonth";

export interface ApifyInputParams {
  keywords: string;
  location: string;
  datePostedWindow: DatePostedWindow;
  limit: number;
}

export interface ApifyProfile {
  id: string;
  actorIds: string[];
  sourceName: string;
  keptFields: string[];
  personalFields: string[];
  costPerResultUsd?: number;
  buildInput(params: ApifyInputParams): Record<string, unknown>;
  toDraft(item: unknown): JobDraft | null;
}

export function normaliseActorId(id: string): string {
  return id.trim().replace("/", "~").toLowerCase();
}
