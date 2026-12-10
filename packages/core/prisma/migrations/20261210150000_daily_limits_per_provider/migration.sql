ALTER TABLE "crawl_runs" ADD COLUMN "budget" INTEGER;
ALTER TABLE "crawl_runs" ADD COLUMN "limit_reached" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "crawl_settings" ADD COLUMN "daily_max_reed" INTEGER NOT NULL DEFAULT 200;
ALTER TABLE "crawl_settings" ADD COLUMN "daily_max_greenhouse" INTEGER NOT NULL DEFAULT 500;
ALTER TABLE "crawl_settings" ADD COLUMN "daily_max_lever" INTEGER NOT NULL DEFAULT 500;
ALTER TABLE "crawl_settings" ADD COLUMN "daily_max_jsonld" INTEGER NOT NULL DEFAULT 200;

UPDATE "crawl_settings" SET "daily_max_reed" = LEAST(GREATEST("max_results_per_run", 1), 1000);

ALTER TABLE "crawl_settings" DROP COLUMN "max_results_per_run";

ALTER TABLE "crawl_settings" ADD CONSTRAINT "crawl_settings_daily_max_range" CHECK (
  "daily_max_reed" >= 1 AND
  "daily_max_greenhouse" >= 1 AND
  "daily_max_lever" >= 1 AND
  "daily_max_jsonld" >= 1
);
