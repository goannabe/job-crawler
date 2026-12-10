ALTER TYPE "source_type" ADD VALUE 'apify';

ALTER TABLE "crawl_settings" ADD COLUMN "daily_max_apify" INTEGER NOT NULL DEFAULT 10;
ALTER TABLE "crawl_settings" ADD COLUMN "provider_apify" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "crawl_settings" DROP CONSTRAINT "crawl_settings_daily_max_range";
ALTER TABLE "crawl_settings" ADD CONSTRAINT "crawl_settings_daily_max_range" CHECK (
  "daily_max_reed" >= 1 AND
  "daily_max_greenhouse" >= 1 AND
  "daily_max_lever" >= 1 AND
  "daily_max_jsonld" >= 1 AND
  "daily_max_apify" >= 1
);

ALTER TABLE "crawl_runs" ADD COLUMN "note" TEXT;
