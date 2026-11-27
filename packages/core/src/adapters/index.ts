import type { SourceType } from "../types";
import { adzunaAdapter } from "./adzuna";
import { greenhouseAdapter } from "./greenhouse";
import { jsonLdAdapter } from "./jsonld";
import { leverAdapter } from "./lever";
import { reedAdapter } from "./reed";
import type { SourceAdapter } from "./types";

export * from "./types";
export { extractJobPostings } from "./jsonld";

/** Registry: source type -> adapter. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- registry mixes adapters with different config types
export const adapters: Record<SourceType, SourceAdapter<any>> = {
  adzuna: adzunaAdapter,
  reed: reedAdapter,
  greenhouse: greenhouseAdapter,
  lever: leverAdapter,
  jsonld: jsonLdAdapter,
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- registry mixes adapters with different config types
export function getAdapter(type: SourceType): SourceAdapter<any> {
  const adapter = adapters[type];
  if (!adapter) throw new Error(`No adapter for source type "${type}"`);
  return adapter;
}

/** Serializable adapter info for the UI (no functions). */
export function adapterCatalog() {
  return Object.values(adapters).map((a) => ({
    type: a.type,
    label: a.label,
    description: a.description,
    requiredEnv: a.requiredEnv as string[],
    exampleConfig: a.exampleConfig,
  }));
}
