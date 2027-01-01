# Technology Stack

**Analysis Date:** 2027-01-01

## Languages

**Primary:**
- Go 1.27.2 (`backend/go.mod`) - GraphQL API server, background sweeps, and seed tools (`backend/cmd/server`, `backend/cmd/seed-demo`, `backend/cmd/seed-bible`)
- TypeScript ^6.0.3 (`frontend/package.json`; `@typescript/native` = `npm:typescript@^7.0.2` runs `svelte-check --tsgo`) - SvelteKit frontend in `frontend/src`

**Secondary:**
- Svelte 5 components (`.svelte`, runes only) in `frontend/src`
- SQL - Postgres migrations in `backend/migrations` (`0000NN_name.up.sql` / `.down.sql`, latest `000041`)
- GraphQL SDL - `backend/schema.graphql`, `backend/messaging.graphql` (gqlgen schema-first)
- TypeScript - browser extension in `extension/src` (`extension/package.json`, `tsc` build)
- Node ESM scripts - `frontend/scripts`, `frontend/stryker-chunked.mjs`, `.claude/agent-registry`

## Runtime

**Environment:**
- Go 1.27 - build stage `golang:1.27-alpine`, runtime `gcr.io/distroless/static-debian12:nonroot` (`backend/Dockerfile`; demo variant `backend/Dockerfile.demo`)
- Node 24 in CI (`node-version: '24'` in `.github/workflows/ci.yml`, `frontend-test.yml`, `claude.yml`)
- Node 22 in the demo image build (`frontend/Dockerfile.demo`, `node:22-alpine`), served by `nginx:1.29-alpine`
- Postgres: Neon (production, managed); `postgres:18` in `backend/docker-compose.yml` and `docker-compose.demo.yml`; `postgres:17` service container in CI (`.github/workflows/ci.yml`)

**Package Manager:**
- Go modules (`backend/go.mod`, `backend/go.sum`); Go tools declared with `tool` directives (gqlgen, air, deadcode)
- pnpm 10 (`version: 10` in `pnpm/action-setup@v6` steps; lockfile `frontend/pnpm-lock.yaml`). `frontend/pnpm-workspace.yaml` holds overrides and `minimumReleaseAge: 1440` (24h). Do not add `pnpm.overrides` to `frontend/package.json`.
- pnpm for the extension as well (`extension/pnpm-lock.yaml`)

## Frameworks

**Core (backend):**
- gqlgen v0.17.98 - schema-first GraphQL server (`backend/gqlgen.yml`, generated code under `backend/internal/adapters/graphql/generated/`)
- chi v5.5.0 + `go-chi/cors` v1.2.2 + `go-chi/httprate` v0.16.1 - routing, CORS, per-IP rate limiting (middleware stack in `backend/internal/server/api.go`)
- `coder/websocket` v1.8.17 - GraphQL subscriptions and realtime (`backend/internal/server/websocket_auth.go`, `backend/internal/adapters/realtime/`)
- GORM v1.31.2 + `gorm.io/driver/postgres` v1.6.3 on `jackc/pgx/v5` v5.14.0 - data access (`backend/internal/adapters/repositories/postgres`, cached wrappers in `repositories/cached`)
- `pilagod/gorm-cursor-paginator/v2` v2.7.0 (pagination); `vikstrous/dataloadgen` v0.0.10 (`backend/internal/adapters/graphql/dataloader`)
- `unrolled/secure` v1.18.0 - security headers; `microcosm-cc/bluemonday` v1.0.27 - HTML sanitization

**Core (frontend):**
- SvelteKit ~3.7.0 (`@sveltejs/kit`) with `@sveltejs/adapter-static` (SPA, `ssr = false`). Kit options are in `sveltekit({...})` in `frontend/vite.config.ts`; there is no `svelte.config.js`. Public env vars must be declared in `frontend/src/env.ts` (Kit 3 substitutes only those in `app.html`).
- Svelte ^5.63.0 (runes only), `svelte-check` ^4.8.2
- Tailwind CSS ^4.3.5 (`@tailwindcss/vite`), `tailwind-variants` ^4.2.1, `tailwind-merge` ^3.7.3
- bits-ui ^2.24.3, vaul-svelte 1.0.0-next.7, `@lucide/svelte` ^1.96.0, svelte-sonner ^1.2.3, clsx ^2.1.1
- TanStack Svelte Query ^6.4.13 and TanStack Svelte Form ^1.33.6
- AG Grid Community 32.3.9 (`@ag-grid-community/*`) + `ag-grid-svelte5` ^1.0.3
- TipTap 3.35.x (`@tiptap/*`, rich text), DOMPurify ^3.5.2, culori ^4.0.2 and `@jaames/iro` ^5.5.2 (color)
- `graphql-request` ^7.4.0 (queries/mutations), `graphql-ws` ^6.5.0 (subscriptions)
- Installable web app via `frontend/static/manifest.webmanifest`; no service worker
- Library code imported through the `#lib` alias (`imports` field in `frontend/package.json`)

**Browser extension:**
- Manifest V3 "Add to Perspectize" extension, `extension/manifest.json` (TypeScript, built with `tsc`; no bundler); dev deps `@types/chrome`, vitest ^4.1.12

**Testing:**
- Go `testing` + testify v1.12.1 + go-sqlmock v1.5.2; Gremlins mutation testing (`backend/Makefile`, `backend/.gremlins.yaml`, pinned `go-gremlins/gremlins@v0.10.2`)
- Vitest ^5.1.2 - `unit` project (jsdom ^31.3.0) and `browser` project (`@vitest/browser-playwright`, `frontend/vitest.config.browser.ts`); `@testing-library/svelte` ^5.4.2, `@testing-library/jest-dom` ^8
- Playwright 1.66.1 (`@playwright/test`) - demo E2E (`pnpm run demo:test`) and recording (`pnpm run demo:record`), config under `frontend/demo`
- Stryker ^10.2.0 (`@stryker-mutator/core`, `@stryker-mutator/vitest-runner`; `frontend/stryker.config.json`)
- Lighthouse CI `@lhci/cli` ^0.18.0 (`frontend/lighthouserc.cjs`), jscpd ^5.4.4 (duplication)

**Build/Dev/Lint:**
- Vite ^8.4.6 (`frontend/vite.config.ts`), `@grafana/faro-rollup-plugin` 0.13.3 (opt-in sourcemap upload, `frontend/scripts/faro-sourcemaps.ts`)
- ESLint ^10.17.0 with `typescript-eslint` parser and `svelte-eslint-parser` (`frontend/eslint.config.js`); dependency-cruiser ^18.9.1 (`frontend/.dependency-cruiser.cjs`); knip ^6.58.0 (`frontend/knip.json`)
- Prettier ^3.10.3 + prettier-plugin-svelte ^4.2.0 (`frontend/.prettierrc`); gofmt for Go
- `air` (live reload, `backend/.air.toml`), gqlgen, golangci-lint (`backend/.golangci.yml`), go-arch-lint (`backend/.go-arch-lint.yml`)
- Make: root `Makefile`, `backend/Makefile`; git hooks in `.hooks/`
- Docker / Compose: `backend/docker-compose.yml`, `docker-compose.demo.yml`, `docker-compose.observability.yml`
- `migrate/migrate:v4.18.3` image runs migrations in the demo compose file

## Key Dependencies

**Critical:**
- `github.com/clerk/clerk-sdk-go/v2` v2.12.0 and `svelte-clerk` ^1.3.0 - authentication (see INTEGRATIONS.md)
- `github.com/svix/svix-webhooks` v1.99.1 - verifies Clerk webhook signatures
- `gorm.io/gorm` v1.31.2 + `jackc/pgx/v5` v5.14.0 - all database access
- `github.com/ravilushqa/otelgqlgen` v0.19.0 and `go.opentelemetry.io/otel` v1.48.0 (with OTLP HTTP exporters) - tracing and metrics
- `@grafana/faro-web-sdk` and `@grafana/faro-web-tracing` 2.18.0 - browser RUM (`frontend/src/lib/telemetry.ts`)

**Infrastructure:**
- `go.opentelemetry.io/contrib/bridges/otelslog` v0.21.1 - bridges `slog` into OTel logs
- `go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp` v0.73.0 and `.../runtime` v0.73.0
- `github.com/joho/godotenv` v1.5.1 - loads local `backend/.env`
- `github.com/air-verse/air` v1.68.0 (dev only, via `tool` directive)

## Configuration

**Environment:**
- Backend: `backend/.env` locally (gitignored; template `backend/.env.example` lists every variable). Loaded by `backend/internal/config/` and `backend/cmd/server/main.go`. Optional JSON config via `CONFIG_PATH` (default `backend/config/config.example.json`).
- Backend variable groups: database (`DATABASE_URL`, `DATABASE_PASSWORD`, `DB_MAX_OPEN_CONNS`, `DB_MAX_IDLE_CONNS`, `DB_CONN_MAX_IDLE_TIME`, `DB_CONN_MAX_LIFETIME`); server and security (`APP_ENV`, `SERVER_PORT`, `CORS_ORIGINS`, `RATE_LIMIT_PER_MIN`); auth (`CLERK_SECRET_KEY`, `CLERK_WEBHOOK_SIGNING_SECRET`); content APIs (`YOUTUBE_API_KEY`, `YOUTUBE_API_CACHE_TTL_SECONDS`, `YOUTUBE_TRENDING_CACHE_TTL_SECONDS`, `TMDB_API_READ_ACCESS_TOKEN`); import concurrency (`IMPORT_ROW_CONCURRENCY`, `IMPORT_LISTING_CONCURRENCY`); source data retention (`SOURCE_DATA_MAX_AGE_DAYS`, `SOURCE_DATA_SWEEP_ENABLED`, `SOURCE_DATA_SWEEP_HOUR_UTC`); messaging (`MESSAGE_RETENTION_MAX`, `MESSAGE_RETENTION_SWEEP_MINUTES`); demo (`DEMO_MODE`, `DEMO_IMPORT_DELAY_MS`); build info (`BUILD_TAG`, `SVL_DEPLOYMENT_BRANCH`, `SVL_DEPLOYMENT_COMMIT_SHA`); telemetry (`OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_EXPORTER_OTLP_HEADERS`, `OTEL_SERVICE_NAME`, `OTEL_TRACES_SAMPLER`, `OTEL_TRACES_SAMPLER_ARG`, `OTEL_RESOURCE_ATTRIBUTES`)
- Frontend: `frontend/.env` locally (gitignored; template `frontend/.env.example`). Values are fixed at build time. Variables include `VITE_GRAPHQL_URL`, `VITE_CLERK_PUBLISHABLE_KEY`, `VITE_DEMO_MODE`, `VITE_APP_ENV`, `VITE_FARO_URL`, `VITE_RUM_TIMINGS`, `VITE_FEATURE_CONTRIBUTE_TAB`, `VITE_SUPPORT_URL`, `VITE_SUPPORT_MONTHLY_URL`, `VITE_SUPPORT_ANNUAL_URL`, `VITE_ONBOARDING_VIDEO_*`
- `frontend/vite.config.ts` derives `PUBLIC_CLERK_ORIGIN`, `PUBLIC_CLERK_SCRIPT_URL` and `PUBLIC_GRAPHQL_ORIGIN` for `frontend/src/app.html`; these are declared in `frontend/src/env.ts`
- Sourcemap upload (build only): `FARO_SOURCEMAP_API_KEY`, `FARO_APP_ID`, `FARO_STACK_ID`, `FARO_API_ENDPOINT`
- Variable names are listed here; values are never committed. See `.docs/SECURITY.md`.

**Build:**
- `backend/gqlgen.yml`, `backend/Makefile`, `backend/.gremlins.yaml`, `backend/.golangci.yml`
- `frontend/vite.config.ts`, `frontend/tsconfig.json`, `frontend/tailwind.config.ts`, `frontend/components.json`, `frontend/stryker.config.json`, `frontend/pnpm-workspace.yaml`
- `frontend/static/_headers`, `frontend/static/_redirects` (static hosting headers and SPA fallback)
- `extension/tsconfig.json`

## Platform Requirements

**Development:**
- Go 1.27, Node 24 + pnpm 10, golang-migrate CLI (for migrations), Docker (demo and observability stacks; Colima is used on macOS)
- `make start` runs the backend on :8080 and the frontend on :5173 (strict port); `make demo-up` serves the Docker demo stack on :4173 with an isolated Postgres
- Local observability: `make obs-up` (Grafana OTel LGTM image `grafana/otel-lgtm` and Grafana Alloy via `docker-compose.observability.yml`; config in `ops/observability/` and `ops/grafana/`)

**Production:**
- Backend: Sevalla application built from the backend Docker image; deploys on changes under `backend/**` reaching `main`
- Database: Neon Postgres (direct, non-pooled connection string)
- Frontend: static SPA build (`frontend/build`) on Sevalla static hosting; production from `main`, PR previews from feature branches

---

*Stack analysis: 2027-01-01*
