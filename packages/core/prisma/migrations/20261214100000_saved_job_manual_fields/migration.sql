CREATE TYPE "saved_job_origin" AS ENUM ('crawled', 'manual', 'imported');

ALTER TABLE "saved_jobs" ADD COLUMN     "url" TEXT,
ADD COLUMN     "salary_text" TEXT,
ADD COLUMN     "applied_at" DATE,
ADD COLUMN     "origin" "saved_job_origin" NOT NULL DEFAULT 'crawled';
