# UK Job Crawler

**One place to search UK tech jobs, gathered from many job sites, with the same job shown only once.**

Job hunting in the UK means checking Reed, other job boards and dozens of company careers pages, and seeing the same role over and over. UK Job Crawler collects postings from those sources on a schedule, cleans them into one consistent format (title, company, city, salary, remote, contract type), groups duplicates into a single listing, and serves them through a fast search UI and a public REST API.

It is also a portfolio project: a small but complete SaaS-style app that shows the full path from scraping and data pipelines to auth, payments, CI/CD and Kubernetes.

> **Status:** work in progress. The crawler, pipeline and search UI run locally today; the rest is planned. See [Roadmap](#roadmap).

---

## What it will do

### For job seekers
- **Search every source at once.** One mixed list across all sources, filtered by keyword, city/region, remote/hybrid, salary, contract type, how recently it was posted, and source.
- **See each job once.** The same role posted on Reed, another job board and the company's own careers page appears as one listing, with an "Apply on …" link for each place it was found.
- **Consistent details.** Salaries are parsed and annualised (so "£400/day" and "£55k" compare), UK locations are mapped to a city and region, and non-UK roles are filtered out.
- **Sign in with Google** to save jobs and track applications (saved → applied → interview → offer → rejected, with notes).
- **Support the project** with a demo subscription or a one-off payment through Stripe (test mode only, no real money; nothing is locked behind payment).

### For admins
- **Manage sources** from the UI: add a company's Greenhouse or Lever board, a Reed keyword search, or any careers page that publishes `JobPosting` structured data; enable, disable, delete, or crawl now.
- **Watch crawl runs** live: what was fetched, what was new or changed, and any errors.
- **Control costs:** paid sources (the Apify connector) have a monthly credit guard and are off by default.

### Under the hood
- **Crawls twice a week** (Mon and Thu, 06:00 UK time) through a Redis-backed job queue, politely: identified user agent, per-site rate limits, retries with backoff, robots.txt respected.
- **Keeps every raw response**, so the cleaning rules can be improved and re-run over history without crawling again.
- **REST API** (`/api/v1/*`) with input validation, pagination, consistent errors and rate limiting, used by the UI itself.
- **Runs anywhere:** `docker compose up` locally; on a private k3s cluster in production with HTTPS, GitOps deploys and monitoring.

## Sources

| Source | How | Cost | Status |
|---|---|---|---|
| Greenhouse job boards (Monzo, GoCardless, Deliveroo, Tide) | public JSON API | free | ✅ |
| Lever job boards (Octopus, Spotify, Palantir) | public JSON API | free | ✅ |
| Reed | official API (key) | free | ✅ |
| Company careers pages | schema.org `JobPosting` JSON-LD | free | ✅ |
| Apify connector | an Apify actor that returns job listings (see [Apify connector](#apify-connector)) | ~$0.002 per result, capped | ✅ off by default, hidden from the public |

## Tech stack

| Area | Choice |
|---|---|
| Web + API | Next.js 16 (App Router), React, TypeScript, zod |
| Background jobs | BullMQ + Redis |
| Database | PostgreSQL 17 (pgvector image) + Prisma 7 with versioned migrations |
| Search | Postgres (Elasticsearch is a future plan) |
| Auth | Better Auth, Google OAuth, user/admin roles (planned) |
| Payments | Stripe Checkout, Customer Portal, webhooks, test mode only |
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
  api -->|rate limit, enqueue| redis[(Redis)]

  redis -->|BullMQ jobs| worker[Worker · apps/worker<br/>fetch → process]
  worker -->|Prisma| pg
  worker -->|index| es

  worker -->|HTTP| sources[Greenhouse · Lever<br/>Reed · JSON-LD]
  worker -->|actor run, capped| apify[Apify<br/>job listings actor]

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

Crawling is **manual for now**: the schedule is off by default (`crawl_settings.schedule.enabled = false`) and the worker never crawls when it starts. Trigger a crawl from **Crawl settings → Crawl now**, with `POST /api/v1/crawl/run`, or with `npm run crawl -- --all`. Greenhouse and Lever need no keys, so you'll have jobs within seconds. Add a Reed key to `.env` to enable that source. To crawl on a schedule, turn it on in the same settings (cron, Europe/London); the running worker picks the change up without a restart. Crawls you queue while the worker is stopped run when it starts, unless they were queued more than 2 hours before it started: those are marked failed with "expired" so old requests don't fire unexpectedly.

### Crawl runner: queue or GitHub Actions

`CRAWL_RUNNER` decides what "Crawl now" does. The default, `queue`, is what local dev and Docker Compose use: runs go to the BullMQ worker and the schedule is editable in the settings. With `CRAWL_RUNNER=github` (the Vercel deployment, which has no always-on worker) the settings page, `POST /api/v1/crawl/run` and the non-inline CLI start the `crawl.yml` workflow through GitHub's `workflow_dispatch` API instead; the response says the crawl was requested and the run appears on **Runs** within about a minute. In that mode the schedule is read-only (it lives in `.github/workflows/crawl.yml`, `0 6 * * 1,4` UTC) and `PATCH /api/v1/crawl/settings` rejects schedule changes with 400. The inline CLI (`--inline`) always runs in the current process, and records `github-actions` as the trigger when `GITHUB_ACTIONS=true`. See `.env.example` and `SERVERS.md` for the variables each environment needs.

### Crawls in production (GitHub Actions)

On the free deployment there is no worker; `.github/workflows/crawl.yml` runs the inline crawl (the same code as `npm run crawl -- --all --inline`, started without the npm wrapper so cancel signals reach it) on `0 6 * * 1,4` (UTC, Monday and Thursday) and when **Crawl now** is pressed on the site. To run one by hand, open **Actions → Crawl → Run workflow**, optionally type a source key (empty means all enabled sources). Only one crawl runs at a time. GitHub keeps one waiting run per queue, so a newer request replaces one that is still waiting to start (it never cancels the crawl that is running). The job has a 30 minute limit. Cancelling it, or hitting the limit, sends the crawl process an interrupt and then a terminate signal; the crawl marks its in-flight runs as cancelled before it exits, as long as the database is reachable. The job summary lists each source's outcome, and the run also shows on the site's **Runs** page.

The job reads its secrets from the GitHub **Environment** called `production` (Settings → Environments): `DIRECT_DATABASE_URL` (required, Neon's direct URL), `REED_API_KEY`, `CRAWLER_USER_AGENT`, `REDIS_URL`, `APIFY_TOKEN` and `APIFY_ACTOR_ID`. The last three are only needed for the Apify connector, and all three are required for it (without `REDIS_URL` the credit guard refuses the run); empty secrets are left unset, and they are passed to the crawl step only. Vercel does not hold the Apify token: in this mode the Apify provider can be switched on in Crawl settings without it, and the Sources page shows "key set in GitHub Actions". GitHub pauses scheduled workflows after 60 days without repository activity; re-enable it from the Actions tab if that happens.

### CLI

```bash
npm run crawl -- --list                      # list sources
npm run crawl -- greenhouse-monzo            # queue one source (worker picks it up)
npm run crawl -- greenhouse-monzo --inline   # run fetch + process right here, no worker needed
npm run crawl -- --all                       # queue all enabled sources
npm run crawl -- --all --inline              # crawl all enabled sources one after another in this process (what GitHub Actions runs); exits non-zero if any source failed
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
  src/services/           business logic shared by pages and the REST API (jobs, stats, runs, crawl settings, manual crawl)
  src/schedule.ts         keeps the BullMQ job scheduler in sync with crawl_settings
  src/queue.ts            BullMQ queues + Redis connection
  src/http.ts             polite fetch (rate limit, retries, robots.txt)
apps/worker/              BullMQ workers, scheduler, seed + crawl CLIs
apps/web/                 Next.js App Router UI
  app/api/v1/             REST endpoints (thin route handlers over the services)
  lib/api/                zod parsing, error format, rate limiting, admin guard, OpenAPI
docker-compose.yml        Postgres (pgvector) + Redis for dev; plus migrate, web and worker for the full stack
apps/web/Dockerfile       web image (Next.js standalone)
apps/worker/Dockerfile    worker image (esbuild bundle) and the migrate target
```

## Run the full stack in Docker

`npm run dev` stays the way to write code. To run everything the way production would (built images, no hot reload):

```bash
docker compose up --build
```

`docker compose up` (the default project) and `npm run dev` are alternatives, not companions. They share port 3000, the same database and the same queues, so do not run both at once.

A `.env` file is optional: without one the stack starts with defaults and no secrets, and the Google, Stripe, Reed and Apify features show as "not configured". If `.env` exists it is passed to `web` and `worker`, so keys you already set for development work in both containers. `DATABASE_URL` and `REDIS_URL` are always overridden to the compose service names. To sign in with Google you need `BETTER_AUTH_SECRET` (and the Google keys) in `.env`; `BETTER_AUTH_URL` defaults to `http://localhost:3000`.

| Service | What it does | Host port |
|---|---|---|
| `postgres` | `pgvector/pgvector:pg17`, data in the `pgdata` volume | `5434` (`POSTGRES_HOST_PORT`) |
| `redis` | `redis:7-alpine`, data in the `redisdata` volume | `6379` (`REDIS_HOST_PORT`) |
| `migrate` | one-off: `prisma migrate deploy`, then the idempotent source seed, then exits | none |
| `web` | Next.js standalone server, health check on `/api/health` | `3000` (`WEB_HOST_PORT`) |
| `worker` | BullMQ workers and scheduler, health check on a heartbeat file | none |

`web` and `worker` wait for `migrate` to finish and for Postgres and Redis to be healthy, so a clean machine needs no extra steps. Every service has a memory limit. No crawl starts by itself: the schedule is off until you turn it on in Crawl settings.

`npm run setup` and `npm run infra:up` still start only `postgres` and `redis`, for development.

To run a second copy next to the dev stack, give it its own project name, ports and container names:

```bash
POSTGRES_HOST_PORT=55434 REDIS_HOST_PORT=56379 WEB_HOST_PORT=33000 \
BETTER_AUTH_URL=http://localhost:33000 \
UJC_POSTGRES_CONTAINER=ujc2-postgres UJC_REDIS_CONTAINER=ujc2-redis \
docker compose -p ujc2 up --build
```

`UJC_ENV_FILE` points at a different env file for `web` and `worker` (default `.env`). For `BETTER_AUTH_URL`, a value in your shell or in the root `.env` wins over the one in `UJC_ENV_FILE`.

### Images and GHCR

Both images are built from the repository root: `apps/web/Dockerfile` (Next.js standalone output, about 230 MB) and `apps/worker/Dockerfile` (the worker bundled into one file with esbuild, about 175 MB). The worker Dockerfile also has a `migrate` target used by compose. Both run as a non-root user.

`.github/workflows/docker.yml` builds both images on every pull request without pushing. After the `CI` workflow succeeds on a push to `main`, it pushes them to GitHub Container Registry with the built-in `GITHUB_TOKEN`:

- `ghcr.io/<owner>/job-crawler-web`
- `ghcr.io/<owner>/job-crawler-worker`

Each is tagged with the full SHA of the commit CI tested, and `latest`. The `migrate` image is not published yet.

## Database and migrations

Two connection strings exist for hosted Postgres such as Neon: `DATABASE_URL` is the pooled (PgBouncer) address the web app uses, and the optional `DIRECT_DATABASE_URL` is the unpooled one. `prisma migrate deploy`, the seed and the crawl CLI use the direct URL when it is set (migrations take session-level locks that a transaction pooler breaks) and fall back to `DATABASE_URL`, so local development needs no change.

The schema lives in `packages/core/prisma/schema.prisma` (Prisma 7.10, `prisma-client` generator, `@prisma/adapter-pg` driver adapter). The tables keep their snake_case names through `@map`/`@@map`, so the Prisma models are `Source`, `CrawlRun`, `RawJob`, `Job` and `JobCluster`.

| Command | What it does |
|---|---|
| `npm run db:migrate` | `prisma migrate dev`: create and apply a migration after you edit `schema.prisma` (pass `-- --name add_x`) |
| `npm run db:deploy` | `prisma migrate deploy`: apply pending migrations (CI, servers, `npm run setup`) |
| `npm run db:generate` | regenerate the client into `packages/core/src/generated/prisma/` (also runs on `npm install`) |
| `npm run db:studio` | Prisma Studio, a DB browser |

`0_init` is the baseline: it recreates the schema the app had before Prisma, and was marked as applied on the existing local database with `prisma migrate resolve --applied 0_init`. Never use `db push` or `migrate reset` on the `ujc` database.

### Why search is still raw SQL

`searchJobs` in `packages/core/src/services/jobs.ts` uses `$queryRaw` with tagged templates (every value is a bound parameter). Prisma's query API can't express it: it needs `DISTINCT ON (cluster_id)` with a custom `ORDER BY` (longest description first) to pick one representative per cluster, a `json_agg` sub-select for the listings, and `count(*) OVER()` for the total in the same round trip. The other raw spots are the same kind of thing: the cluster upsert (`INSERT … ON CONFLICT … RETURNING id`, which must return the row under concurrent workers) and the reprocess query (`DISTINCT ON (source_id, source_job_id)`). Everything else uses the Prisma Client API.

### Integration tests

`npm run test:integration` creates the `ujc_test` database on the same Postgres if it is missing, runs `prisma migrate deploy` on it, and truncates the tables before each test. It refuses to run against any database whose name doesn't end in `_test`. Set `TEST_DATABASE_URL` to use another server. `npm test` stays unit-only.

## Continuous integration

Three workflows live in `.github/workflows/`.

| Workflow | Jobs (check names) | Runs on |
|---|---|---|
| `ci.yml` (CI) | `Lint, typecheck, test, build`, `Dependency audit` | every PR, pushes to `main` |
| `docker.yml` (Docker) | `Build web image`, `Build worker image` (no push); `Publish web image`, `Publish worker image` | PRs; publish only after CI succeeded on `main` |
| `codeql.yml` (CodeQL) | `Check repository visibility`, `Analyze (javascript-typescript)` | PRs, pushes to `main`, weekly |

**What blocks a PR.** The `Lint, typecheck, test, build` job runs lint, Prettier, typecheck, unit tests with coverage, migrations on an empty Postgres, integration tests with coverage (Postgres 17 and Redis 7 service containers), the web build and a plain-Node smoke test. Any failing step fails the job. `Dependency audit` fails on a production dependency advisory of `high` or above unless it is listed in `.github/audit-allowlist.json` with a reason. Both Docker image builds must succeed too.

**Coverage.** `npm run test:coverage` (unit) and `npm run test:integration:coverage` write to `coverage/unit` and `coverage/integration`. Each Jest config has a global threshold set just under the current numbers, so coverage can't quietly collapse; raise it when coverage rises. CI writes statements, branches, functions, lines (total and the 10 lowest files) to the run's job summary and uploads the `coverage` artifact (lcov and the HTML report). `npm run coverage:summary` prints the same tables locally.

**Audit.** `npm run audit:prod` runs `npm audit --omit=dev`, prints a table and appends it to the job summary. Set `AUDIT_FAIL_ON=critical` to loosen the gate. `npm audit fix --force` suggests downgrading Prisma and Cheerio: don't take it. Remaining advisories and why they don't apply at runtime are listed in the allow-list reasons and below the gate in each summary.

**Publishing images.** `docker.yml` listens for `CI` finishing on `main`. It publishes only when the conclusion is `success` and the trigger was a push, checks out the exact commit CI tested (`workflow_run.head_sha`) and tags the images with that SHA and `latest`. A red CI means no new image.

**No bots.** There is no Dependabot and no PR-comment bot. Results go to job summaries, which you open from the run page.

**CodeQL and branch protection switch on with the repository going public.** Both need a public repo on a free GitHub account. Until then the CodeQL `Analyze` job is skipped (the `Check repository visibility` job reads `private` from the API), so nothing fails. Once the repo is public CodeQL starts by itself. To protect `main`, create a fine-grained token with Administration: write on this repo, then run:

```bash
read -s GITHUB_TOKEN; export GITHUB_TOKEN
scripts/apply-branch-protection.sh                             # owner/repo from the origin remote
scripts/apply-branch-protection.sh --dry-run                   # validate the ruleset, no network
```

It creates or updates the ruleset in `.github/rulesets/main.json`: PR required (no approvals needed), the four required checks above (`Lint, typecheck, test, build`, `Dependency audit`, `Build web image`, `Build worker image`), no force-push, no deletion, CodeQL results of `high` or above block merging, and repository admins can bypass. Run it after CodeQL has analysed `main` once, so the code scanning rule has results to read.

## Authentication

Google sign-in through [Better Auth](https://www.better-auth.com) (v1.7, Prisma adapter). Users, sessions and linked accounts are in Postgres (`users`, `sessions`, `accounts`, `verifications`). Better Auth's routes live under `/api/auth/*` (one catch-all handler, `apps/web/app/api/auth/[...all]/route.ts`). The app runs without Google credentials: public pages work and `/sign-in` says "Google sign-in isn't configured".

- **Roles:** `user` (default) and `admin`. An account whose **verified** Google email is in `ADMIN_EMAILS` (comma-separated, case-insensitive, spaces ignored) is an admin. The role is recomputed from the environment on every request, and the stored role is re-synced at each sign-in, so removing an email revokes admin on the next request (restart the web server after editing `.env`).
- **Admin is enforced in two places.** `apps/web/proxy.ts` (Next.js 16's renamed middleware) runs first on `/sources`, `/runs`, `/account/*`, `/api/v1/crawl/*`, `/api/v1/sources/*`, `/api/v1/me/*` and `/api/v1/billing/*`: signed-out visitors are redirected to `/sign-in?returnTo=...` (APIs answer `401` JSON), non-admins get a `403` page (APIs `403` JSON). Then every admin route handler calls `requireAdmin()` again and the admin pages call `requireAdminPage()`, because relying on the proxy alone is a known bypass risk.
- **Signed-in features:** a Save button on job cards and in the job drawer, and **Account > Saved jobs** (`/account/saved`) with a status (saved, applied, interview, offer, rejected) and notes for every saved job. A saved job keeps a title/company/location snapshot, so it still shows if the posting later disappears.
- **Zero cost:** Google OAuth sign-in is free for apps in "Testing" mode with up to 100 test users, and nothing else here needs a paid service.

### Google setup checklist (about 10 minutes)

1. Open <https://console.cloud.google.com/>, create a project (any name).
2. **APIs & Services > OAuth consent screen**: user type **External**, fill in the app name and your email, leave **Publishing status = Testing**, and under **Test users** add every Google account that will sign in (including your own admin account).
3. **APIs & Services > Credentials > Create credentials > OAuth client ID**, application type **Web application**.
4. **Authorized JavaScript origins:** `http://localhost:3000`
5. **Authorized redirect URIs:** `http://localhost:3000/api/auth/callback/google`
6. Copy the client ID and secret into `.env`:

   ```bash
   GOOGLE_CLIENT_ID=...apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=...
   BETTER_AUTH_URL=http://localhost:3000
   BETTER_AUTH_SECRET=$(openssl rand -base64 32)   # paste the generated value
   ADMIN_EMAILS=you@gmail.com                      # the account that should be admin
   ```

7. Restart `npm run dev`, open <http://localhost:3000/sign-in> and sign in. Your account should now see **Crawl settings** in the menu.

When you deploy under a real domain (M9), add that domain's origin and `https://<domain>/api/auth/callback/google` in the same client and change `BETTER_AUTH_URL`.

## Payments (Stripe test mode)

A demo of Stripe in **test mode only**: a "Supporter" subscription (£3/month) and a one-off "Buy me a coffee" (£3). Nothing is locked behind payment. The billing page is **Account > Billing** (`/account/billing`) and shows the test card, your status, a portal button and your payment history; supporters get a badge in the header menu. Without Stripe keys the app runs normally and the billing page says "Payments not configured" (billing endpoints answer `503 billing_not_configured`).

**Safety:** a `STRIPE_SECRET_KEY` that does not start with `sk_test_` is rejected (logged as a warning, payments stay disabled), and `npm run stripe:setup` refuses to run with one.

### Setup

1. Create a free account at <https://dashboard.stripe.com/register>. Test mode is on by default. Copy the **secret key** (`sk_test_...`) from <https://dashboard.stripe.com/test/apikeys> into `.env` as `STRIPE_SECRET_KEY`. There is no publishable key because hosted Checkout is a plain redirect and nothing in the browser talks to Stripe.
2. Create the products, prices and a Customer Portal configuration (safe to re-run; prices are found by `lookup_key` `supporter_monthly` and `coffee_one_off`, so no price IDs go in `.env`):

   ```bash
   npm run stripe:setup
   ```

3. Install the [Stripe CLI](https://docs.stripe.com/stripe-cli), run `stripe login`, then forward webhooks to the app:

   ```bash
   stripe listen --events checkout.session.completed,customer.subscription.created,customer.subscription.updated,customer.subscription.deleted,invoice.paid,invoice.payment_failed --forward-to localhost:3000/api/v1/webhooks/stripe
   ```

4. Copy the `whsec_...` it prints into `.env` as `STRIPE_WEBHOOK_SECRET` and restart `npm run dev`. Keep `stripe listen` running while you try payments.
5. Open <http://localhost:3000/account/billing>, subscribe or buy a coffee with card `4242 4242 4242 4242`, any future expiry and any CVC. Use **Manage subscription** to cancel in the portal.

Checkout success and cancel URLs and the portal return URL are built from `BETTER_AUTH_URL`, never from request headers. After returning from Stripe, the billing page polls `GET /api/v1/me/billing` every 5 seconds (at most 12 times) until the webhook has landed, then refreshes itself and drops the query parameters, so no manual reload is needed.

### Events handled

| Event | Effect |
|---|---|
| `checkout.session.completed` | One-off: a `payments` row. Subscription: links the Stripe customer to the user |
| `customer.subscription.created` / `updated` / `deleted` | Fetches the subscription from Stripe (before the transaction) and upserts the `subscriptions` row (status, price lookup key, period end, cancel at period end, scheduled `cancel_at`, canceled at) |
| `invoice.paid` | A `payments` row for the subscription invoice (this is how renewals reach the history) |
| `invoice.payment_failed` | A `failed` payment row. The subscription's `past_due` status comes from Stripe's own `customer.subscription.updated` |
| anything else | Recorded in `stripe_events` and acknowledged with `200` |

### Idempotency and ordering

- The webhook reads the raw body (`request.text()`) and verifies it with `stripe.webhooks.constructEvent` against `STRIPE_WEBHOOK_SECRET`. Missing or bad signature: `400`. Bodies over 1 MB get `413`.
- The event id is inserted into `stripe_events` **in the same database transaction** as the changes (`INSERT ... ON CONFLICT DO NOTHING`). A replayed event finds the id already there and changes nothing (`200`, `duplicate: true`). If a handler fails, the transaction rolls back, including the event id, and the route returns `500` so Stripe retries.
- Subscription events trigger a `subscriptions.retrieve` before the transaction, and the current Stripe state is stored instead of the event payload, so events in the same second can arrive in any order. A failed retrieve returns `500` (Stripe retries; the event id is not recorded); a `404` is logged and acknowledged.
- Subscription rows are written with one `INSERT ... ON CONFLICT DO UPDATE ... WHERE last_event_at <= excluded.last_event_at`, so an older event that arrives late cannot overwrite newer state.
- Events for a customer the app does not know are logged and acknowledged, never crashed on.
- Users are matched through `users.stripe_customer_id`, falling back to the `userId` metadata that Checkout puts on the session and subscription.

## REST API

All endpoints are JSON under `/api/v1`. Interactive docs: **http://localhost:3000/api/docs** (Scalar, loaded from a CDN), generated from the same zod schemas that validate requests: `GET /api/v1/openapi.json`.

| Method | Path | Auth | What it does |
|---|---|---|---|
| GET | `/api/v1/jobs` | none | Search, one row per de-duplicated job. Query: `q`, `location`, `remote` (onsite/hybrid/remote), `employmentType`, `source` (reed/greenhouse/lever/jsonld), `salaryMin` (annual GBP), `postedWithinDays`, `sort` (newest/salary), `page`, `pageSize` |
| GET | `/api/v1/jobs/{clusterId}` | none | One job with every source it was found on. `404` if unknown, or if none of its postings is shown to you (see [Source visibility](#source-visibility)) |
| GET | `/api/v1/stats` | none | Counts of jobs, clusters, merged duplicates, sources (public sources only, unless you are an admin) |
| GET | `/api/v1/me` | signed in | `{ id, name, email, image, role }`. `401` when signed out. Supporter status is on `/api/v1/me/billing` |
| GET | `/api/v1/me/saved-jobs` | signed in | Your saved jobs, newest first. Query: `status` (saved/applied/interview/offer/rejected), `page`, `pageSize` |
| POST | `/api/v1/me/saved-jobs` | signed in | Body `{ clusterId, status?, notes? }`. `201` when created, `200` with the existing row if already saved, `404` for an unknown job. Stores a title/company/location snapshot |
| PATCH | `/api/v1/me/saved-jobs/{id}` | signed in | Body `{ status?, notes? }` (notes up to 2000 characters). `404` for an id that is not yours |
| DELETE | `/api/v1/me/saved-jobs/{id}` | signed in | `204`. `404` for an id that is not yours |
| GET | `/api/v1/me/billing` | signed in | `{ configured, supporter, canManage, subscription, payments }`: subscription status (`status`, `supporter`, `currentPeriodEnd`, `cancelAtPeriodEnd`) and payment history, newest first. Reads the database only |
| POST | `/api/v1/billing/checkout` | signed in | Body `{ mode: "subscription" \| "one_off" }` returns `{ url }` for Stripe Checkout. `409 already_subscribed`, `503 billing_not_configured` |
| POST | `/api/v1/billing/portal` | signed in | Returns `{ url }` for the Stripe Customer Portal. `409 no_customer` if the account has never paid |
| POST | `/api/v1/webhooks/stripe` | Stripe signature | Called by Stripe. No session, no cross-site check; the `Stripe-Signature` header is verified against the raw body. See [Payments](#payments-stripe-test-mode) |
| GET | `/api/v1/sources` | admin | Every source with its `publicVisible` flag, job count and last run |
| PATCH | `/api/v1/sources/{key}` | admin | Body `{ publicVisible: boolean }`: show or hide a source on the public site. `404` for an unknown key. The only source write endpoint. See [Source visibility](#source-visibility) |
| GET | `/api/v1/crawl/settings` | admin | Search filter, per-run limit, schedule, provider switches |
| PATCH | `/api/v1/crawl/settings` | admin | Partial update. Saving the schedule upserts or removes the BullMQ job scheduler. The response carries `scheduleSync: "ok" \| "pending"`; `pending` means the row saved but Redis could not be reached |
| POST | `/api/v1/crawl/run` | admin | Crawl now across every enabled provider. `202` with run ids and `skipped` (providers at their daily limit), `409` if a crawl is already queued or running or if every enabled provider is at its daily limit (`daily_limit_reached`) |
| GET | `/api/v1/crawl/runs` | admin | Runs, newest first. Query: `status`, `page`, `pageSize` |
| GET | `/api/health` | none | DB check |

Conventions:

- `GET /api/v1/jobs` returns `listingCount` and `sources: [{ type, name, count }]` for each job instead of every listing (a job merged from 54 postings would otherwise bloat the page). `GET /api/v1/jobs/{clusterId}` returns every listing. This replaced an earlier `listings` array before the first release.
- Lists return `{ "data": [...], "page": 1, "pageSize": 20, "total": 734 }`. `pageSize` is capped at 100 (the web UI offers 20, 50 and 100).
- Errors always look like `{ "error": { "code": "invalid_input", "message": "...", "details": [...] } }`. `400` invalid input, `401` not signed in, `403` signed in but not an admin (or a cross-site request, see below), `404`, `409`, `429`, `500` (generic message, details only in the server log).
- Rate limits (Redis, per IP, fixed one-minute window): 60 requests for reads, 10 for admin writes (`PATCH` settings, `POST` run), 60 for signed-in writes (saved jobs, billing), 300 for the Stripe webhook. Every response has `X-RateLimit-Limit`, `X-RateLimit-Remaining` and `X-RateLimit-Reset` (epoch seconds). Over the limit you get `429` with `Retry-After`. If Redis is down the limiter fails open and logs it.
- Signed-in and admin endpoints authenticate with the Better Auth session cookie (HttpOnly, SameSite=Lax), so they are called from the browser, not with a token. Admin endpoints also need the `admin` role. See [Authentication](#authentication). `ADMIN_API_TOKEN` no longer exists.
- CSRF: state-changing requests (`POST`, `PATCH`, `PUT`, `DELETE`) to `/api/v1` are refused with `403 cross_site_request` when `Sec-Fetch-Site` is not `same-origin`/`none` or when `Origin` is not this app's origin (or `BETTER_AUTH_URL`'s). Better Auth's own origin checks only cover `/api/auth/*`, so this check is ours.

```bash
curl 'http://localhost:3000/api/v1/jobs?q=engineer&remote=hybrid&pageSize=5'

curl http://localhost:3000/api/v1/me     # 401 until you sign in
```

The signed-in and admin endpoints use your browser session, so try them from the browser (the Crawl settings and Saved jobs pages call them) or copy the session cookie from your browser's dev tools into curl with `-H 'cookie: ...'`.

Crawl settings live in one row of `crawl_settings`. The search filter (keywords, location, distance, posted within N days) applies to Reed; Greenhouse, Lever and JSON-LD crawl their fixed company boards and are only switched on or off with the provider flags. Every provider also has a **max jobs per day** (`limits.dailyMaxPerProvider`, default Reed 200, Greenhouse 500, Lever 500, JSON-LD 200, at most 1000). The limit is shared by all of a provider's boards and counts what its runs fetched since 00:00 Europe/London. A run's `fetched` is the number of unique accepted postings it stored: postings that pass the adapter's `toDraft` and the UK-only policy, deduplicated by source job id across the whole run (rejected ones neither count nor get stored). Before storing each batch, the run claims allowance in a short transaction under a per-provider Postgres advisory lock (limit minus `fetched` of all that provider's runs today), so parallel boards share the allowance batch by batch and never exceed it, and a second crawl the same day only gets the remainder. A run that starts with nothing left finishes at once without calling the source. `GET /api/v1/crawl/settings` returns read-only `usage` per provider (`usedToday`, `limit`, `remaining`, `resetsAt`). `POST /api/v1/crawl/run` leaves exhausted providers out and lists them in `skipped`; when every enabled provider is exhausted it returns `409 daily_limit_reached`. Runs cut short by the limit have `limitReached: true` in `GET /api/v1/crawl/runs`. The schedule is a 5-field cron in Europe/London, one fixed minute (so at most hourly), default `0 6 * * 1,4`, off by default. The **Crawl settings** page is a client of these endpoints and uses your admin session.

### UK-only

The app stores UK-based jobs only (England, Scotland, Wales and Northern Ireland). This is fixed in code (`APP_CONFIG.crawl.country = "GB"`) and applies to every source through one policy in `packages/core/src/normalize/uk-policy.ts`, run in the pipeline after an adapter turns a payload into a draft and before anything is stored:

- Any UK signal accepts the job: a UK marker (UK, GB, England, Scotland, Wales, Northern Ireland), a UK postcode with or without the space, a known UK town, region or county, or a source country of GB. Explicit non-UK signals (country names or codes, US states, major non-UK cities, Europe, EMEA, EU, Worldwide, Global) reject it unless a UK marker or postcode is also present.
- City and region come from a known place name first. When none matches, the postcode area (the leading letters of the postcode, with or without the space) is looked up in a fixed table of UK postcode areas (`GU` becomes Guildford, South East; the London areas `E EC N NW SE SW W WC` become London). Jersey, Guernsey and the Isle of Man (`JE`, `GY`, `IM`) are not mapped to a UK region. Run `npm run crawl -- --reprocess` after changing this: dedupe keys use the city.
- Locations with neither signal are decided per source: Reed is a UK job board, so unknown locations are kept; Greenhouse, Lever and career pages are international, so unknown locations are dropped.
- The crawl settings `search.location` must be blank (the whole UK) or a UK place; a clearly non-UK value is rejected with `400`. Reed gets no `locationName` when it is blank.
- `npm run crawl -- --reprocess [source-key]` re-applies the policy to stored raw data and removes jobs that no longer qualify, then deletes empty clusters. Add `--dry-run` to print, per source, how many jobs would be removed and some examples, without changing anything.

### Global settings

Two kinds of settings, kept apart on purpose:

| Where | What | Who changes it |
|---|---|---|
| `packages/core/src/config.ts` (`APP_CONFIG`, deeply frozen) | the country (GB), page size options (20/50/100), default and maximum page size (100), the ceiling for each provider's daily limit (1000), schedule timezone (Europe/London), the stale-run window (2 h), rate limits (60 reads, 10 admin writes per minute), HTTP timeout and retries for crawling | a developer: edit the file, then deploy |
| `crawl_settings` table (admin API and the Crawl settings page) | search filter, max jobs per day per provider, schedule, provider switches | an admin, at runtime |

The admin API cannot change anything in `config.ts`. It only validates against it: a daily limit above the ceiling is rejected with `400` naming the limit and the provider, and `GET /api/v1/crawl/settings` returns the read-only value as `fixed.dailyMaxPerProviderCeiling` so the form can show the maximum.

## Apify connector

An optional, paid source that runs an [Apify](https://apify.com) actor and reads the job listings it returns. It is **off by default** and the app works without it.

On the live deployment the connector runs from GitHub Actions (`crawl.yml`) with `APIFY_TOKEN`, `APIFY_ACTOR_ID` and `REDIS_URL` set as `production` environment secrets. Its jobs are hidden from the public site by default and shown to admins only (see [Source visibility](#source-visibility)).

### Setup

1. Create an Apify account and copy your API token (Apify Console, Settings, Integrations).
2. Add two variables to `.env`:
   - `APIFY_TOKEN`: your API token.
   - `APIFY_ACTOR_ID`: the actor to run, as `owner/actor-name` or `owner~actor-name`.
3. Run `npm run db:seed` to add the `apify` source, then open **Crawl settings** (`/sources`), tick **Apify** and set its daily limit (default 10 jobs per day).

If either variable is missing, or the actor has no profile (see below), the provider shows as "not configured", cannot be switched on from the UI, and any crawl skips it with a note on the run. Nothing crashes.

### What a run does

The worker starts the actor run through the Apify REST API, polls until it finishes, then reads the run's dataset. It sends your search keywords, your UK search location (or "United Kingdom"), a result limit taken from the day's remaining allowance, and a date window based on the last successful Apify run: 24 hours or less asks for the past 24 hours, up to 7 days the past week, anything older (or no earlier run) the past month. The run is also capped with `maxItems` and a maximum total charge, and always started with 512 MB of memory so its cost is fixed.

### Credit guard

Apify bills per result, so the connector keeps a monthly spend estimate in Redis (`ujc:apify:spend:YYYY-MM`, month in Europe/London, expires after 40 days). The cost model is fixed in `APP_CONFIG` (not editable from the UI): about $0.002 per result and $0.005 per run (a deliberate overestimate: the real start charge at 512 MB is a few hundredths of a cent), against a $4.00 monthly budget.

- Before a run, the worst case for that run (limit x cost per result + run cost) is reserved atomically. If the estimate plus that reservation would go above the budget, the run is not started and is recorded as skipped with a note.
- After a run, the reservation is replaced by the larger of two figures: the cost Apify reports for the run, and the estimate (results returned, not only the ones kept, times the per-result cost, plus the run cost). The reported figure covers platform usage and may not include the per-result charge, so the estimate acts as a floor. A run that fails after starting is charged at least its worst case.
- The $4.00 budget leaves $1.00 of margin under Apify's $5 free monthly credit, because the estimate can be off.
- The settings page shows "Apify: $X.XX of $4.00 used this month", and `GET /api/v1/crawl/settings` returns the same as `apifySpend`.
- If Redis is down the guard fails closed: the Apify run is skipped.

### Personal data

Listings may include information about the people who posted them. The connector keeps an allow-list of listing fields (id, link, title, company, location, salary, description, posted date, employment type, seniority, workplace type, apply URL) and drops everything else, including any poster name, title, photo or profile link, before anything is written to the database. A second check removes any key that looks personal.

### Adding another actor

To add another actor, add a profile file under `packages/core/src/adapters/apify/profiles/` and register it in `profiles/index.ts`. A profile lists the actor ids it matches, builds the actor's input, maps its output items to a job, names the fields to keep and strip, and can override the cost per result. The actor named in `APIFY_ACTOR_ID` picks the profile; an actor without a profile counts as not configured.

## Source visibility

Admins choose, per source, whether its jobs appear on the public site. **Crawl settings** (`/sources`) has a **Shown on public site** switch on every source row, backed by `PATCH /api/v1/sources/{key}` with `{ "publicVisible": true | false }` (admin only, same-origin check, 10 writes per minute; `404 source_not_found` for an unknown key). `GET /api/v1/sources` lists the sources with the flag. A hidden source keeps crawling; only the display changes.

- "Public" means signed-out visitors and signed-in users without the `admin` role. Admins always see everything, with a "Hidden from public" badge on hidden sources and listings.
- Non-admins never receive postings from hidden sources: not in the job list, job detail, stats, the Source filter, saved jobs or `GET /api/v1/jobs*`. A merged job is shown if at least one of its postings is visible; they then see only the visible postings, and the title, company, salary and location come from a visible posting. Hidden postings are removed before the one-per-job pick in the search SQL, so totals and pages stay correct. A job with no visible posting returns `404` (not `403`) for non-admins. A saved job whose postings are all hidden disappears from the user's list but its row is kept, and returns if the source is shown again.
- The column is `sources.public_visible` (default true). The migration hides existing `apify` sources and the seed creates new `apify` sources hidden and the others shown. Re-seeding never overwrites an admin's choice.
- **Caching.** Results depend on who is asking, so none of this is cached. Every page and route that reads jobs sets `dynamic = "force-dynamic"` (Next.js then sends `Cache-Control: private, no-cache, no-store`), the app uses no `fetch` cache, `unstable_cache`, `"use cache"` or `cacheComponents`, and the three public job endpoints add `Cache-Control: private, no-store` and `Vary: Cookie` for any CDN or browser in between. The job drawer's in-browser cache is cleared on sign-out and when a source is switched. `apps/web/tests/api/guards.test.ts` fails if a viewer-dependent route is made static or a data cache is introduced.
- **Who is asking.** Public routes read the session through `getOptionalSessionUser`: a request without a Better Auth session cookie is public immediately, with no database lookup and no auth setup. Only requests that carry a session cookie are verified (signature, expiry, role from `ADMIN_EMAILS`). A forged, expired or unreadable session is treated as public; public routes never return `401`.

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
| **M1** Prisma | Drizzle → Prisma 7, versioned migrations, integration tests against real Postgres in CI | ✅ done |
| **M2** REST API | service layer, `/api/v1/*` endpoints, zod validation, Redis rate limiting, pagination, OpenAPI docs | 🚧 in review |
| **M2b** Elasticsearch | future plan: search index beside Postgres, typo tolerance, facet counts | 💤 |
| **M3** Auth | Google sign-in (Better Auth), user/admin roles, saved jobs with application status | 🚧 in review |
| **M4** Payments | Stripe Checkout (subscription + one-off), Customer Portal, idempotent webhooks | 🚧 in review |
| **M5** Worker + Apify | twice-weekly cron, shared Redis rate limit, Apify connector with a monthly credit guard | 🚧 in review |
| **M6** Docker | web and worker images, full stack with `docker compose up`, images pushed to GHCR | 🚧 in review |
| **M7** CI hardening | coverage and audit in the job summary, CodeQL, publish gated on CI, branch protection ruleset | 🚧 in review |
| **M8** Docs | screenshots, decisions and trade-offs, demo flow | ⬜ |
| **M9** Private cloud | k3s, Helm, HTTPS via cert-manager, Sealed Secrets, ArgoCD, Prometheus + Grafana, backups | ⬜ |

**Not planned for now:** AI duplicate detection, email alerts, paid feature tiers, end-to-end browser tests.
