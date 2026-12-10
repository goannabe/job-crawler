CREATE TABLE "crawl_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "search_keywords" TEXT NOT NULL DEFAULT 'software engineer',
    "search_location" TEXT,
    "search_distance_miles" INTEGER,
    "search_posted_within_days" INTEGER,
    "max_results_per_run" INTEGER NOT NULL DEFAULT 500,
    "schedule_enabled" BOOLEAN NOT NULL DEFAULT false,
    "schedule_cron" TEXT NOT NULL DEFAULT '0 6 * * 1,4',
    "provider_reed" BOOLEAN NOT NULL DEFAULT true,
    "provider_greenhouse" BOOLEAN NOT NULL DEFAULT true,
    "provider_lever" BOOLEAN NOT NULL DEFAULT true,
    "provider_jsonld" BOOLEAN NOT NULL DEFAULT false,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crawl_settings_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "crawl_settings" ADD CONSTRAINT "crawl_settings_single_row" CHECK ("id" = 1);

INSERT INTO "crawl_settings" ("id") VALUES (1);
