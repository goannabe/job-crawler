# UK Job Crawler

**One place to search UK tech jobs, gathered from many job sites, with the same job shown only once.**

Job hunting in the UK means checking Reed, LinkedIn and dozens of company careers pages, and seeing the same role over and over. UK Job Crawler collects postings from those sources on a schedule, cleans them into one consistent format (title, company, city, salary, remote, contract type), groups duplicates into a single listing, and serves them through a fast search UI and a public REST API.

It is also a portfolio project: a small but complete SaaS-style app that shows the full path from scraping and data pipelines to auth, payments, CI/CD and Kubernetes.

> **Status:** work in progress. The crawler, pipeline and search UI run locally today; the rest is planned. See [Roadmap](#roadmap).

---

## What it will do

### For job seekers
- **Search every source at once.** One mixed list across all sources, filtered by keyword, city/region, remote/hybrid, salary, contract type, how recently it was posted, and source.
- **See each job once.** The same role posted on Reed, LinkedIn and the company's own careers page appears as one listing, with an "Apply on …" link for each place it was found.
- **Consistent details.** Salaries are parsed and annualised (so "£400/day" and "£55k" compare), UK locations are mapped to a city and region, and non-UK roles are filtered out.
- **Sign in with Google** to save jobs and track applications (saved → applied → interview → offer → rejected, with notes).
- **Support the project** with a demo subscription or a one-off payment through Stripe (test mode only, no real money; nothing is locked behind payment).

### For admins
- **Manage sources** from the UI: add a company's Greenhouse or Lever board, a Reed keyword search, or any careers page that publishes `JobPosting` structured data; enable, disable, delete, or crawl now.
- **Watch crawl runs** live: what was fetched, what was new or changed, and any errors.
- **Control costs:** paid sources (the Apify LinkedIn scraper) have a monthly credit guard and are off by default.

### Under the hood
- **Crawls twice a week** (Mon and Thu, 06:00 UK time) through a Redis-backed job queue, politely: identified user agent, per-site rate limits, retries with backoff, robots.txt respected.
- **Keeps every raw response**, so the cleaning rules can be improved and re-run over history without crawling again.
- **REST API** (`/api/v1/*`) with input validation, pagination, consistent errors and rate limiting, used by the UI itself.
- **Elasticsearch** search index beside Postgres for typo-tolerant, ranked search with filter counts, falling back to Postgres if it is down.
- **Runs anywhere:** `docker compose up` locally; on a private k3s cluster in production with HTTPS, GitOps deploys and monitoring.

## Sources

| Source | How | Cost | Status |
|---|---|---|---|
| Greenhouse job boards (Monzo, GoCardless, Deliveroo, Tide) | public JSON API | free | ✅ |
| Lever job boards (Octopus, Spotify, Palantir) | public JSON API | free | ✅ |
| Reed | official API (key) | free | ✅ |
| Company careers pages | schema.org `JobPosting` JSON-LD | free | ✅ |
| LinkedIn | Apify actor `curious_coder/linkedin-jobs-scraper` | ~$0.002 per result, capped | ⬜ planned, off by default |

## Tech stack

| Area | Choice |
|---|---|
| Web + API | Next.js 16 (App Router), React, TypeScript, zod |
| Background jobs | BullMQ + Redis |
| Database | PostgreSQL 17 (pgvector image) + Prisma 7 with versioned migrations |
| Search | Elasticsearch (planned) |
| Auth | Better Auth, Google OAuth, user/admin roles (planned) |
| Payments | Stripe Checkout, Customer Portal, webhooks, test mode (planned) |
| Testing | Jest: unit tests plus integration tests against a real Postgres |
| CI/CD | GitHub Actions; container images to GHCR (planned) |
| Infrastructure | Docker Compose; k3s, Helm, Traefik + cert-manager, ArgoCD, Prometheus + Grafana (planned) |

## Target architecture

```mermaid
flowchart LR
  user([Browser]) -->|HTTPS| ingress[Traefik Ingress<br/>+ cert-manager]
  ingress --> web

  subgraph web[Next.js 16 · apps/web]
    pages[Pages]
    api[REST API<br/>/api/v1/*]
    svc[Service layer<br/>packages/core]
    pages --> svc
    api --> svc
  end

  svc -->|Prisma| pg[(Postgres 17)]
  svc -->|search| es[(Elasticsearch)]
  api -->|rate limit, enqueue| redis[(Redis)]

  redis -->|BullMQ jobs| worker[Worker · apps/worker<br/>fetch → process]
  worker -->|Prisma| pg
  worker -->|index| es

  worker -->|HTTP| sources[Greenhouse · Lever<br/>Reed · JSON-LD]
  worker -->|actor run, capped| apify[Apify<br/>LinkedIn jobs]

  api <-->|OAuth| google[Google]
  api <-->|Checkout / Portal| stripe[Stripe test mode]
  stripe -->|webhook| api
```

---

## Quick start

Requirements: Node 22+, Docker.

```bash
cp .env.example .env          # add API keys if you have them (optional)
npm install
npm run setup                 # starts Postgres + Redis, applies migrations, seeds sources
npm run dev                   # web on http://localhost:3000 + worker
```

Crawling is **manual for now**: the worker doesn't crawl on a schedule or when it starts. Trigger a crawl from **Sources → Crawl now**, or with `npm run crawl -- --all`. Greenhouse and Lever need no keys, so you'll have jobs within seconds. Add a Reed key to `.env` to enable that source. To turn the schedule back on, set `ENABLE_SCHEDULER=true` (every `CRAWL_INTERVAL_MINUTES`). Crawls you queue while the worker is stopped run when it starts, unless they were queued more than 2 hours before it started: those are marked failed with "expired" so old requests don't fire unexpectedly.

### CLI

```bash
npm run crawl -- --list                      # list sources
npm run crawl -- greenhouse-monzo            # queue one source (worker picks it up)
npm run crawl -- greenhouse-monzo --inline   # run fetch + process right here, no worker needed
npm run crawl -- --all                       # queue all enabled sources
npm run crawl -- --reprocess                 # re-normalise stored raw data — no network
npm test                                     # unit tests (normalisers, dedupe, JSON-LD)
npm run test:integration                     # DB tests against a real Postgres (ujc_test database)
npm run typecheck
```

---

## How the pipeline works today

```
                  ┌──────────── Next.js (apps/web) ────────────┐
   Browser ─────▶ │ Jobs search · Job detail · Sources · Runs  │
                  │ server actions ──▶ enqueue crawl           │
                  └───────────────┬────────────────▲───────────┘
                                  │ BullMQ         │ SQL (read)
                                  ▼                │
 scheduler (every N min) ─▶ [crawl-fetch] ─▶ Fetch worker ─▶ raw_jobs (BRONZE: payload as-is, hashed)
                                                  │               │ only new/changed payloads
                                                  ▼               ▼
                                         [crawl-process] ─▶ Process worker
                                                                  │ adapter.toDraft() → normalizeDraft()
                                                                  ▼
                                                  jobs (SILVER: canonical schema)
                                                                  │ dedupe key
                                                                  ▼
                                                  job_clusters (GOLD: one row per real-world posting)
```

**Design choices worth talking about:**

| Concern | Approach |
|---|---|
| Many different sources | **Adapter pattern.** Each source implements `crawl()` (talk to the site) and `toDraft()` (map fields). Adding a site means one file. |
| Changing parsers | **Bronze/silver/gold layers.** Raw payloads are stored untouched, so `--reprocess` replays history through improved rules without re-crawling. |
| Wasted work | **Content hashing.** A unique index on `(source, job id, payload hash)` means unchanged postings are skipped and only touched for `last_seen_at`. |
| Scaling | **One queue per stage**, so fetch (network-bound) and process (CPU/DB-bound) scale independently. Later this becomes KEDA autoscaling on queue depth. |
| Being a good citizen | User-Agent, per-host rate limit, retries with backoff + `Retry-After`, robots.txt for HTML crawling, official APIs where they exist. |
| Reliability | Idempotent upserts, retries on the process stage, graceful shutdown on SIGTERM (for K8s rolling updates), a run log for every crawl. |
| Data quality | Pure, unit-tested normalisers. Salaries are parsed only when plausible. Non-UK roles on international boards are filtered out. |

### How de-duplication works (no AI yet)

Matching **by ID only works within one source**. Re-crawling Reed returns the same Reed `jobId`, so `(source, source_job_id)` is a unique key and repeat crawls update in place. Across sources, though, the same job has *different* IDs: Reed `5512345`, Greenhouse `7343996`.

Cross-source matching therefore uses a **dedupe key**:

```
normalised company | normalised title | place
"Monzo Bank Ltd" + "Sr. Back-End Engineer - London (Hybrid)"   →  monzo bank|senior backend engineer|london
"Monzo Bank"     + "Senior Backend Engineer"  @ Central London →  monzo bank|senior backend engineer|london   ✅ same cluster
```

The key is stored in an indexed column, and clusters are assigned with `INSERT … ON CONFLICT`, so matching a new job is **one index lookup**. It never compares against all 50k jobs, and stays fast at any size. Duplicates are **grouped, not deleted**: the UI shows one card with "Found on 3 sources".

Matching is deliberately **exact**: anything uncertain stays a separate listing, so a few duplicates slip through rather than different jobs being merged. Known misses: recruitment agencies re-posting under their own name, and heavily reworded titles. AI matching (embeddings plus pgvector) could catch those later; it is deferred for now.

---

## Project structure

```
packages/core/            shared library (TypeScript source, no build step)
  src/adapters/           reed, greenhouse, lever, jsonld (+ registry)
  src/normalize/          title/company/location/salary/remote parsing, dedupe key, tests
  prisma/                 schema.prisma + versioned migrations (prisma.config.ts is one level up)
  src/db/                 Prisma client singleton (driver adapter: @prisma/adapter-pg)
  src/generated/prisma/   generated client (git-ignored, built by `npm run db:generate`)
  src/integration/        integration tests (real Postgres)
  src/pipeline.ts         fetch → raw → process → jobs/clusters
  src/queries.ts          search (raw SQL) + admin/read queries (Prisma Client)
  src/queue.ts            BullMQ queues + Redis connection
  src/http.ts             polite fetch (rate limit, retries, robots.txt)
apps/worker/              BullMQ workers, scheduler, seed + crawl CLIs
apps/web/                 Next.js App Router UI
docker-compose.yml        Postgres (pgvector) + Redis for local dev
```

## Database and migrations

The schema lives in `packages/core/prisma/schema.prisma` (Prisma 7.10, `prisma-client` generator, `@prisma/adapter-pg` driver adapter). The tables keep their snake_case names through `@map`/`@@map`, so the Prisma models are `Source`, `CrawlRun`, `RawJob`, `Job` and `JobCluster`.

| Command | What it does |
|---|---|
| `npm run db:migrate` | `prisma migrate dev`: create and apply a migration after you edit `schema.prisma` (pass `-- --name add_x`) |
| `npm run db:deploy` | `prisma migrate deploy`: apply pending migrations (CI, servers, `npm run setup`) |
| `npm run db:generate` | regenerate the client into `packages/core/src/generated/prisma/` (also runs on `npm install`) |
| `npm run db:studio` | Prisma Studio, a DB browser |

`0_init` is the baseline: it recreates the schema the app had before Prisma, and was marked as applied on the existing local database with `prisma migrate resolve --applied 0_init`. Never use `db push` or `migrate reset` on the `ujc` database.

### Why search is still raw SQL

`searchJobs` in `packages/core/src/queries.ts` uses `$queryRaw` with tagged templates (every value is a bound parameter). Prisma's query API can't express it: it needs `DISTINCT ON (cluster_id)` with a custom `ORDER BY` (longest description first) to pick one representative per cluster, a `json_agg` sub-select for the listings, and `count(*) OVER()` for the total in the same round trip. The other raw spots are the same kind of thing: the cluster upsert (`INSERT … ON CONFLICT … RETURNING id`, which must return the row under concurrent workers) and the reprocess query (`DISTINCT ON (source_id, source_job_id)`). Everything else uses the Prisma Client API.

### Integration tests

`npm run test:integration` creates the `ujc_test` database on the same Postgres if it is missing, runs `prisma migrate deploy` on it, and truncates the tables before each test. It refuses to run against any database whose name doesn't end in `_test`. Set `TEST_DATABASE_URL` to use another server. `npm test` stays unit-only.

## Adding a source

Use **Sources → Add a source** in the UI, or add an entry to `packages/core/src/seed-data.ts`:

- **Greenhouse company:** find `boards.greenhouse.io/<token>` or `job-boards.greenhouse.io/<token>` on their careers page, then use config `{ "boardToken": "<token>" }`.
- **Lever company:** `jobs.lever.co/<site>`, then `{ "site": "<site>" }`.
- **Career page:** `{ "startUrls": ["https://company.com/careers"] }`. This only works if the pages embed `JobPosting` JSON-LD, and robots.txt is respected.

Watch for name clashes. The `wise` and `cleo` Greenhouse boards, for example, belong to unrelated US companies, and the UK filter will skip all of their jobs.

---

## Roadmap

| Milestone | What it adds | Status |
|---|---|---|
| **M0** Foundations | monorepo, adapters, normalisation, dedupe, search UI, CLI; ESLint, Prettier, Jest, GitHub Actions CI | ✅ done |
| **M1** Prisma | Drizzle → Prisma 7, versioned migrations, integration tests against real Postgres in CI | 🚧 in review |
| **M2** REST API | service layer, `/api/v1/*` endpoints, zod validation, Redis rate limiting, pagination | ⬜ |
| **M2b** Elasticsearch | search index beside Postgres, typo tolerance, facet counts, `reindex` command | ⬜ |
| **M3** Auth | Google sign-in (Better Auth), user/admin roles, saved jobs with application status | ⬜ |
| **M4** Payments | Stripe Checkout (subscription + one-off), Customer Portal, idempotent webhooks | ⬜ |
| **M5** Worker + Apify | twice-weekly cron, shared Redis rate limit, LinkedIn via Apify with a monthly credit guard | ⬜ |
| **M6** Docker | web and worker images, full stack with `docker compose up`, images pushed to GHCR | ⬜ |
| **M7** CI hardening | coverage on PRs, CodeQL, branch protection | ⬜ |
| **M8** Docs | screenshots, decisions and trade-offs, demo flow | ⬜ |
| **M9** Private cloud | k3s, Helm, HTTPS via cert-manager, Sealed Secrets, ArgoCD, Prometheus + Grafana, backups | ⬜ |

**Not planned for now:** AI duplicate detection, email alerts, paid feature tiers, end-to-end browser tests.
