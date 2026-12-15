# Personal Job Tracker

A personal job tracker for UK job hunting: find jobs gathered from several job sites, save the ones you like, and track each application from saved to offer.

**Live demo:** https://jobs.milesnguyen.dev

## What it does

- A job application tracker: a board with Saved, Applied, Interview, Offer and Rejected columns. Drag cards between columns, keep notes and the date applied, and add jobs from anywhere by pasting a link (Greenhouse, Lever or any page with `JobPosting` data) or typing the details in.
- Sign in with email and password, or with Google.
- Crawls job sites twice a week and on demand, keeping UK jobs only.
- Cleans every posting into the same format: title, company, city, salary (annualised), remote or on-site, contract type.
- Groups the same job found on different sites into one listing, with a link to each.
- Search and filter by keyword, location, salary, remote, contract type, date posted and source.
- A **Software engineering** page that shows only developer roles across all sources.
- Admins choose which sources the public site shows, change crawl settings, start a crawl and watch its progress.
- A public REST API with OpenAPI docs at `/api/docs`.
- Stripe test-mode payments (demo only, no real money).

## Sources

- **Reed** (official API, free key)
- **Greenhouse** company job boards (e.g. Monzo, GoCardless, Deliveroo, Tide)
- **Lever** company job boards (e.g. Octopus Energy, Spotify, Palantir)
- **Company career pages** that publish `JobPosting` structured data (supported, none set up by default)
- **Apify crawler** (optional, paid)

## Tech stack

- **App:** Next.js 16, React, TypeScript
- **Data:** PostgreSQL with Prisma, Redis
- **Crawling:** a Node worker with a BullMQ queue locally, GitHub Actions in production
- **Auth and payments:** Better Auth (email/password and Google), Stripe
- **Testing and CI:** Jest, GitHub Actions
- **Hosting:** Vercel, Neon (Postgres), Upstash (Redis); Docker Compose for running it all locally
- **Deploys:** every merge to `main` that passes CI runs the database migrations, deploys to Vercel and smoke-tests the live site (`.github/workflows/deploy.yml`); `/api/health` reports 503 if the database is missing a migration

## Getting started

Requirements: Node 22+ and Docker.

```bash
cp .env.example .env
npm install
npm run setup                       # starts Postgres and Redis, creates the tables, adds the sources
npm run crawl -- --all --inline     # fetches jobs (Greenhouse and Lever need no keys)
npm run dev                         # http://localhost:3000
```

API keys are optional. Add them to `.env` to turn on the matching features: `REED_API_KEY` for Reed, Google OAuth keys for Google sign-in (email/password sign-in needs no keys), a Stripe test key for payments. `.env.example` lists them by feature.

To run everything in containers instead: `docker compose up --build`.

Tests: `npm test` (unit) and `npm run test:integration` (needs the local database from `npm run setup`).

## Licence

MIT
