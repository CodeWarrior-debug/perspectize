# External Integrations

**Analysis Date:** 2027-01-01

## APIs & External Services

Real, demo-fixture and unconfigured adapters are chosen in one place: `backend/internal/assembly/externals.go` (demo mode swaps YouTube, import listing and sign-in for offline stand-ins). Wire new outside-world clients there, behind a port in `backend/internal/core/ports/services`.

**Content metadata (backend, server-side HTTP):**
- YouTube Data API v3 (`https://www.googleapis.com/youtube/v3`) - video metadata, Trending chart, channel import listing
  - Client: `backend/internal/adapters/youtube/` (`client.go`, `parser.go`, `cache.go`, `channel_lister.go`)
  - Auth: `YOUTUBE_API_KEY` (query parameter on the API call)
  - Cache: in-memory, `YOUTUBE_API_CACHE_TTL_SECONDS` (default 21600) and `YOUTUBE_TRENDING_CACHE_TTL_SECONDS` (default 3600)
  - Demo mode: offline fixture client wired in `backend/internal/assembly/externals.go`
- TMDB API v3 (`https://api.themoviedb.org/3`) - movie lookup and search, trending, person import listing
  - Client: `backend/internal/adapters/tmdb/` (`client.go`, `cache.go`, `person_lister.go`, `fixture_client.go` for demo mode, `unconfigured.go` when no token)
  - Auth: `TMDB_API_READ_ACCESS_TOKEN` (v4 read-access bearer token); a blank token makes movie lookups fail with "not configured"
- Open Library (`https://openlibrary.org`) - book search, cached trending, ISBN and work records; no key
  - Client: `backend/internal/adapters/openlibrary/` (`client.go`, `work.go`, `cache.go`)
- Wikidata API (`https://www.wikidata.org/w/api.php`) - entity lookups, with Wikipedia links; no key, retries with backoff
  - Client: `backend/internal/adapters/wikidata/client.go`
- Arbitrary web pages - page metadata reader (`backend/internal/adapters/webpage/client.go`): SSRF-guarded (public addresses only, ports 80/443), size and redirect caps, identifies itself with a bot user agent

**Authentication and identity (server-side Clerk calls):**
- Clerk Backend API - user directory lookups (`backend/internal/adapters/auth/clerk_directory.go`), session token verification (`backend/internal/adapters/auth/token_verifier.go`) via `clerk-sdk-go`; see Authentication below

**Loaded directly by the browser:**
- Clerk-hosted `clerk-js` script, preloaded from `frontend/src/app.html` using `PUBLIC_CLERK_SCRIPT_URL` (derived in `frontend/vite.config.ts`)
- Cloudflare challenges (`https://challenges.cloudflare.com`) - script and frame allowed in the CSP for Clerk's bot check
- YouTube embeds (`https://www.youtube-nocookie.com`, `https://www.youtube.com`) and thumbnails (`https://i.ytimg.com`)
- TMDB images (`https://image.tmdb.org`), Open Library covers (`https://covers.openlibrary.org`, `frontend/src/lib/utils/bookFormatting.ts`)
- Google Fonts (`https://fonts.googleapis.com` stylesheet, `https://fonts.gstatic.com` files) - `frontend/src/lib/fonts/googleFonts.ts`
- Grafana Faro collector (`*.grafana.net`, see Monitoring below)
- Bible reference outbound links (e.g. `frontend/src/lib/utils/bibleCommentary.ts`, biblegateway, biblehub, stepbible)
- A new browser-side origin must be added to the Content-Security-Policy `<meta>` tag in `frontend/src/app.html`

**Payments (outbound links only):**
- Stripe Payment Links - tip and monthly/annual subscription buttons open Stripe-hosted pages. No Stripe SDK, no API calls, no webhooks.
  - Config: `frontend/src/lib/contribute/config.ts`; URLs from `VITE_SUPPORT_URL`, `VITE_SUPPORT_MONTHLY_URL`, `VITE_SUPPORT_ANNUAL_URL` (https only; each link hidden if unset)
  - Gated by `VITE_FEATURE_CONTRIBUTE_TAB`

**Browser extension (Chrome):**
- "Add to Perspectize" extension (`extension/`, Manifest V3) - sends the current page to the app's add page; it makes no API calls of its own
  - Target origin is the user's configured app address, stored via the options page (`extension/src/options.ts`, `extension/src/baseUrl.ts`); URL built in `extension/src/addUrl.ts`
  - Store listing checklist: `extension/STORE_LISTING.md` (Chrome Web Store publication not yet completed)

**Reference data (offline seed, not runtime):**
- Berean Standard Bible and STEP Bible files, pinned in `data/bible/sources.json`, seeded by `backend/cmd/seed-bible` (see `data/bible/README.md`)

## Data Storage

**Databases:**
- Neon Postgres (production) - `postgres:18` in local and demo Docker stacks; `postgres:17` service container in CI
  - Connection: `DATABASE_URL` (must be the DIRECT, non-pooler connection string, because the realtime listener uses LISTEN/NOTIFY, which the pooler does not support; `sslmode=require`)
  - Connection pool: `DB_MAX_OPEN_CONNS`, `DB_MAX_IDLE_CONNS`, `DB_CONN_MAX_IDLE_TIME`, `DB_CONN_MAX_LIFETIME`
  - Client: GORM + pgx (`backend/internal/adapters/repositories/postgres`), cached wrappers in `backend/internal/adapters/repositories/cached`; statement counting in `backend/pkg/database/statement_counter.go`
  - Migrations: golang-migrate SQL in `backend/migrations`; applied by hand per environment, never from an agent session against the shared database (see `.docs/MIGRATION_ROLLOUT.md`)
  - Realtime: `pg_notify` and LISTEN (`backend/internal/adapters/realtime/notifier.go`, `listener.go`), fanned out by `hub.go` to WebSocket subscriptions; in-process presence in `presence.go`
  - Preview branches: per PR that changes migrations, `.github/workflows/neon-preview-branch.yml` (see `.docs/NEON_BRANCHING.md`)

**File Storage:**
- No object storage and no user file uploads to a bucket. Onboarding videos come from `frontend/static/onboarding/` or a URL in `VITE_ONBOARDING_VIDEO_*`.

**Caching:**
- In-process memory only (YouTube, TMDB trending, Open Library, `repositories/cached`); not shared across replicas and reset on restart or deploy
- Static asset cache headers: `frontend/static/_headers`

**Scheduled jobs (in-process, no external scheduler):**
- Source data sweep: deletes fetched source counts older than `SOURCE_DATA_MAX_AGE_DAYS` (default 28); runs daily at `SOURCE_DATA_SWEEP_HOUR_UTC` only when `SOURCE_DATA_SWEEP_ENABLED=true`; also available as the admin `runSourceDataSweep` mutation
- Message retention sweep: `MESSAGE_RETENTION_MAX` / `MESSAGE_RETENTION_SWEEP_MINUTES` (off when max is 0)

## Authentication & Identity

**Auth Provider:**
- Clerk (hosted identity; users and sessions live in Clerk)
  - Backend: `backend/internal/adapters/auth/` (`clerk_middleware.go`, `token_verifier.go`, `clerk_directory.go`, `webhook_handler.go`). HTTP, WebSocket (`backend/internal/server/websocket_auth.go`) and webhook paths share one identity resolver.
  - Frontend: `svelte-clerk` (`frontend/src/lib/auth`); publishable key from `VITE_CLERK_PUBLISHABLE_KEY` (or `PUBLIC_CLERK_PUBLISHABLE_KEY`)
  - `CLERK_SECRET_KEY` is required when `APP_ENV=production` (`backend/internal/config/security.go`)
  - Demo mode: unsigned `Bearer demo.<persona>` tokens resolved by `backend/internal/demo/token_verifier.go` against seeded personas (`backend/internal/demo/identity_directory.go`); refused when `APP_ENV=production` (`backend/internal/config/demo.go`)

## Monitoring & Observability

**Error Tracking / RUM:**
- Grafana Faro (browser errors, web vitals, fetch tracing): `frontend/src/lib/telemetry.ts`; endpoint `VITE_FARO_URL`, environment `VITE_APP_ENV`, extra timing events `VITE_RUM_TIMINGS`; blank `VITE_FARO_URL` disables telemetry
- Optional sourcemap upload at build time via `@grafana/faro-rollup-plugin` (`frontend/scripts/faro-sourcemaps.ts`)

**Traces/Metrics/Logs:**
- OpenTelemetry over OTLP/HTTP, exported to Grafana Cloud (`backend/pkg/telemetry`). Variables: `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_EXPORTER_OTLP_HEADERS` (secret, set only in the hosting dashboard), `OTEL_SERVICE_NAME`, `OTEL_TRACES_SAMPLER`, `OTEL_TRACES_SAMPLER_ARG`, `OTEL_RESOURCE_ATTRIBUTES`. A blank endpoint disables export.
- Instrumentation: `otelhttp`, `otelgqlgen`, `otelslog`, runtime metrics; log redaction covered by `backend/pkg/telemetry/redact_test.go`
- Local stack: `docker-compose.observability.yml` (`grafana/otel-lgtm`, `grafana/alloy`) + `ops/observability/` and `ops/grafana/` (`make obs-up`, `make obs-smoke`); runbook `.docs/OBSERVABILITY.md`

**Logs:**
- Structured `slog` JSON, bridged to OTel when enabled. Health endpoints are served by the backend (`/health`, `/ready`, `/version`; `backend/internal/adapters/web/handlers/version.go`).

## CI/CD & Deployment

**Hosting:**
- Sevalla: backend application (Docker image from `backend/Dockerfile`) and frontend static site. Deploys are path-filtered (`backend/**`, `frontend/**`); the frontend site also builds PR previews.
- Database: Neon (not hosted by the application platform)

**CI Pipeline:**
- GitHub Actions (`.github/workflows/`):
  - `ci.yml` - Go build, test and gofmt against a `postgres:17` service; demo E2E with Playwright
  - `frontend-test.yml` - `svelte-check`, unit and browser Vitest, build
  - `mutation.yml` - Gremlins mutation testing for the backend (`go-gremlins/gremlins-action`)
  - `codeql.yml`, `trivy.yml` - code and image security scanning
  - `migration-labels.yml` - syncs migration labels on open PRs
  - `neon-preview-branch.yml` - creates a Neon preview branch per PR that changes migrations
  - `tag-main.yml` - tags `main` builds with a deterministic `v<date>-<sha>` tag
  - `claude.yml` - comment-triggered `anthropics/claude-code-action@v1`, with a narrow `--allowed-tools` allowlist
- Dependabot (`.github/dependabot.yml`): `gomod`, `npm`, `github-actions`, `docker` ecosystems

## Environment Configuration

**Required env vars:**
- Backend: `DATABASE_URL`; `CLERK_SECRET_KEY` in production. Set `CORS_ORIGINS` explicitly in production (code default is `*`). `APP_ENV=production` refuses `DEMO_MODE=true`.
- Frontend (build time): `VITE_GRAPHQL_URL` (falls back to localhost) and a Clerk publishable key (`VITE_` or `PUBLIC_` prefix)
- Optional: a blank `TMDB_API_READ_ACCESS_TOKEN` disables movie lookups; a blank `YOUTUBE_API_KEY` makes YouTube fetches fail; a blank `CLERK_WEBHOOK_SIGNING_SECRET` leaves the Clerk webhook route unregistered

**Secrets location:**
- Local: `backend/.env` and `frontend/.env` (gitignored; templates `backend/.env.example` and `frontend/.env.example` list every variable)
- Deployed backend: the hosting platform's environment settings
- CI: GitHub Actions secrets
- See `.docs/SECURITY.md` for generation, rotation and incident response. Agents do not read `.env` files.

## Webhooks & Callbacks

**Incoming:**
- `POST /webhooks/clerk` - Clerk user sync; Svix signature verified with `CLERK_WEBHOOK_SIGNING_SECRET` (`backend/internal/adapters/auth/webhook_handler.go`, `github.com/svix/svix-webhooks`). The route is registered only when the signing secret is set.
- WebSocket endpoint for GraphQL subscriptions, authenticated with the same identity resolver as HTTP (`backend/internal/server/websocket_auth.go`)

**Outgoing:**
- None. The backend makes outbound HTTP calls only to the content APIs listed above, and the page-metadata reader fetches arbitrary public pages on user request.

---

*Integration audit: 2027-01-01*
