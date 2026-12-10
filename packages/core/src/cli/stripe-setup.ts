import Stripe from "stripe";
import { env } from "../env";
import { assertTestKey, ensureStripeCatalog } from "../services/billing-setup";

async function main(): Promise<void> {
  const key = assertTestKey(env().STRIPE_SECRET_KEY);
  const stripe = new Stripe(key, { maxNetworkRetries: 2, appInfo: { name: "uk-job-crawler" } });
  await ensureStripeCatalog(stripe);
  console.log("Stripe test catalog is ready.");
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
