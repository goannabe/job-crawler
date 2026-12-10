-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "source_type" AS ENUM ('reed', 'greenhouse', 'lever', 'jsonld');

-- CreateEnum
CREATE TYPE "run_status" AS ENUM ('queued', 'running', 'succeeded', 'failed');

-- CreateEnum
CREATE TYPE "remote_type" AS ENUM ('onsite', 'hybrid', 'remote', 'unknown');

-- CreateEnum
CREATE TYPE "employment_type" AS ENUM ('full_time', 'part_time', 'contract', 'temporary', 'internship', 'unknown');

-- CreateEnum
CREATE TYPE "salary_period" AS ENUM ('year', 'month', 'day', 'hour');

-- CreateTable
CREATE TABLE "sources" (
    "id" SERIAL NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "source_type" NOT NULL,
    "config" JSONB NOT NULL DEFAULT '{}',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "last_crawled_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crawl_runs" (
    "id" SERIAL NOT NULL,
    "source_id" INTEGER NOT NULL,
    "status" "run_status" NOT NULL DEFAULT 'queued',
    "trigger" TEXT NOT NULL DEFAULT 'manual',
    "fetched" INTEGER NOT NULL DEFAULT 0,
    "new_or_changed" INTEGER NOT NULL DEFAULT 0,
    "processed" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMPTZ(6),
    "finished_at" TIMESTAMPTZ(6),

    CONSTRAINT "crawl_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "raw_jobs" (
    "id" BIGSERIAL NOT NULL,
    "source_id" INTEGER NOT NULL,
    "crawl_run_id" INTEGER,
    "source_job_id" TEXT NOT NULL,
    "content_hash" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "fetched_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "raw_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_clusters" (
    "id" SERIAL NOT NULL,
    "dedupe_key" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "job_clusters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "jobs" (
    "id" SERIAL NOT NULL,
    "source_id" INTEGER NOT NULL,
    "source_job_id" TEXT NOT NULL,
    "cluster_id" INTEGER,
    "raw_job_id" BIGINT,
    "url" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "title_normalized" TEXT NOT NULL,
    "company" TEXT NOT NULL,
    "company_normalized" TEXT NOT NULL,
    "location_raw" TEXT,
    "city" TEXT,
    "region" TEXT,
    "postcode_area" TEXT,
    "remote" "remote_type" NOT NULL DEFAULT 'unknown',
    "employment_type" "employment_type" NOT NULL DEFAULT 'unknown',
    "salary_min" INTEGER,
    "salary_max" INTEGER,
    "salary_currency" TEXT,
    "salary_period" "salary_period",
    "salary_annual_min" INTEGER,
    "salary_annual_max" INTEGER,
    "salary_raw" TEXT,
    "description" TEXT,
    "category" TEXT,
    "posted_at" TIMESTAMPTZ(6),
    "expires_at" TIMESTAMPTZ(6),
    "dedupe_key" TEXT NOT NULL,
    "content_hash" TEXT NOT NULL,
    "first_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
ALTER TABLE "sources" ADD CONSTRAINT "sources_key_unique" UNIQUE ("key");

-- CreateIndex
CREATE INDEX "crawl_runs_created_idx" ON "crawl_runs"("created_at");

-- CreateIndex
CREATE INDEX "crawl_runs_source_idx" ON "crawl_runs"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "raw_jobs_source_job_hash_uq" ON "raw_jobs"("source_id", "source_job_id", "content_hash");

-- CreateIndex
ALTER TABLE "job_clusters" ADD CONSTRAINT "job_clusters_dedupe_key_unique" UNIQUE ("dedupe_key");

-- CreateIndex
CREATE INDEX "jobs_cluster_idx" ON "jobs"("cluster_id");

-- CreateIndex
CREATE INDEX "jobs_dedupe_key_idx" ON "jobs"("dedupe_key");

-- CreateIndex
CREATE INDEX "jobs_last_seen_idx" ON "jobs"("last_seen_at");

-- CreateIndex
CREATE INDEX "jobs_posted_idx" ON "jobs"("posted_at");

-- CreateIndex
CREATE UNIQUE INDEX "jobs_source_job_uq" ON "jobs"("source_id", "source_job_id");

-- AddForeignKey
ALTER TABLE "crawl_runs" ADD CONSTRAINT "crawl_runs_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "sources"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "raw_jobs" ADD CONSTRAINT "raw_jobs_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "sources"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "raw_jobs" ADD CONSTRAINT "raw_jobs_crawl_run_id_crawl_runs_id_fk" FOREIGN KEY ("crawl_run_id") REFERENCES "crawl_runs"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "sources"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_cluster_id_job_clusters_id_fk" FOREIGN KEY ("cluster_id") REFERENCES "job_clusters"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

