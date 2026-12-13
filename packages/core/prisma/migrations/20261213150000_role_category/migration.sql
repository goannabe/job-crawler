CREATE TYPE "role_category" AS ENUM ('software_engineering', 'other');

ALTER TABLE "jobs" ADD COLUMN     "role_category" "role_category" NOT NULL DEFAULT 'other';

CREATE INDEX "jobs_role_category_last_seen_idx" ON "jobs"("role_category", "last_seen_at");
