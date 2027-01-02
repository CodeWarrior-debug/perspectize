# Architecture

**Analysis Date:** 2027-01-01

## Pattern Overview

**Overall:** Monorepo with a hexagonal (ports and adapters) Go GraphQL backend and a client-only SvelteKit SPA frontend (TanStack Query over GraphQL).

**Key Characteristics:**
- Dependencies point inward: `backend/internal/adapters/*` -> `backend/internal/core/ports/*` -> `backend/internal/core/domain/`. Domain imports no adapters. New service code must not import `internal/adapters/*` or GORM.
- Known exceptions in the services layer: `backend/internal/core/services/content_service.go` imports `adapters/youtube` and `adapters/tmdb`; `content_service_webpage.go` and `import_service_file.go` import `adapters/webpage`; `retention.go` and `source_data_retention.go` take repositories or `*gorm.DB` rather than ports. Do not copy these into new code.
- Schema-first GraphQL (gqlgen): `backend/schema.graphql` and `backend/messaging.graphql` generate `backend/internal/adapters/graphql/generated/generated.go` and `backend/internal/adapters/graphql/model/models_gen.go`. Resolvers live in `backend/internal/adapters/graphql/resolvers/*.resolvers.go` (follow-schema layout). Config: `backend/gqlgen.yml`.
- Manual dependency injection: `backend/cmd/server/main.go` builds repositories and services, `backend/internal/assembly/externals.go` picks outside-world adapters, and `backend/internal/server/api.go` assembles the HTTP/GraphQL stack from `server.Deps` (the same `Deps` is used by `backend/test/roundtrips`).
- Decorator caching repositories wrap Postgres repositories in `backend/internal/adapters/repositories/cached/` (user, category, todo action). `main.go` wires `cached.NewUserRepository`, `cached.NewCategoryRepository`, `cached.NewTodoActionRepository`; the rest are used uncached.
- Messaging uses GraphQL WebSocket subscriptions, fanned out by an in-process hub (`backend/internal/adapters/realtime/hub.go`) fed by Postgres LISTEN/NOTIFY (`realtime/notifier.go`, `realtime/listener.go`). Presence is tracked in `realtime/presence.go`.
- Frontend is SPA-only: `frontend/src/routes/+layout.ts` sets `ssr = false`, `prerender = false`, `csr = true`. Built with `adapter-static`. No service worker is registered anywhere in `frontend/src`.

## Layers

**Domain:** `backend/internal/core/domain/`. One file per concept (`content.go`, `perspective.go`, `perspective_metrics.go`, `user.go`, `user_todo.go`, `messaging.go`, `import_job.go`, `source_data.go`, `category.go`, `bible_reference.go`, `bible_interlinear.go`, `trending.go`, `realtime.go`, `buildinfo.go`, `youtube_url.go`, `webpage_url.go`, `movie_input.go`, and more). Shared rules: `audience.go` (privacy), `content_errors.go` (error kinds), `perspective_contract.go` (perspective validation), `content_facts.go` (sort/filter facts), `pagination.go`, `labels.go`, `errors.go`.

**Ports:**
- Repository ports: `backend/internal/core/ports/repositories/` (`content_repository.go`, `perspective_repository.go`, `perspective_metrics_repository.go`, `linked_perspective_reader.go`, `user_repository.go`, `user_todo_repository.go`, `todo_action_repository.go`, `category_repository.go`, `import_job_repository.go`, `source_data_repository.go`, `message_repository.go`, `message_thread_repository.go`, `message_retention.go`, `bible_reference_repository.go`, `build_info_repository.go`).
- Service and external-client ports: `backend/internal/core/ports/services/` (`content_service.go`, `perspective_service.go`, `perspective_metrics_service.go`, `user_service.go`, `user_todo_service.go`, `category_service.go`, `messaging_service.go`, `import_service.go`, `import_source.go`, `message_hub.go`, `source_data_purger.go`, `identity_resolver.go`, `token_verifier.go`, `clerk_directory.go`, and external clients `youtube_client.go`, `movie_client.go`, `book_client.go`, `webpage_client.go`, `wikidata_client.go`).

**Services:** `backend/internal/core/services/`. Use cases, owner checks, rate limiting (`ratelimit.go`), sanitization (`sanitize.go`), content creation (`content_pipeline.go`), import staging, identity resolution (`identity_resolver.go`), retention (`retention.go`, `source_data_retention.go`, `daily_schedule.go`), and the latest-value fan-out (`latest_hub.go`). Each aggregate has `<aggregate>_service.go`; large services split into sibling files (`content_service_passage.go`, `content_service_webpage.go`, `import_service_file.go`, `import_service_webpage.go`, `import_service_labels.go`, `user_todo_plan.go`, `user_todo_service_setup.go`).

**Assembly:** `backend/internal/assembly/externals.go`. `NewExternals(Settings)` returns real, demo, or unconfigured adapters (YouTube, movie, book, web page, Wikidata, import listers, Clerk directory, token verifier). `Externals.ContentOptions()` wires the optional clients into `ContentService`. `SettingsFrom(cfg, demoCfg)` converts configuration.

**Driving adapters:**
- GraphQL: `backend/internal/adapters/graphql/` (`resolvers/`, `directives/` for `@auth` and `@owner`, `dataloader/dataloader.go` for batched nested fields, `model/messaging.go` hand-written model).
- HTTP: `backend/internal/adapters/web/handlers/version.go`; `backend/internal/adapters/web/middleware/` (`ratelimit.go`, `secureheaders.go`, `contenttype.go`).
- Auth: `backend/internal/adapters/auth/` (`clerk_middleware.go`, `token_verifier.go`, `webhook_handler.go` for Clerk webhooks, `clerk_directory.go`, `context.go`).
- Realtime: `backend/internal/server/websocket_auth.go` authenticates WebSocket connections and runs presence sessions.

**Driven adapters:**
- Postgres via GORM with pgx: `backend/internal/adapters/repositories/postgres/` (`gorm_*_repository.go`, `gorm_models.go`, `gorm_mappers.go`, `gorm_messaging_mappers.go`). Shared SQL: `audience_sql.go` (privacy as SQL), `content_facts.go`, `content_filter.go`, `paging.go` (cursor paginator, `listPage`), `perspective_metrics_sql.go`, `perspective_metrics_cte.go`. `*.sqlx.bak` files are not compiled.
- External sources: `backend/internal/adapters/{youtube,tmdb,openlibrary,webpage,wikidata}/`. `webpage` is the SSRF-safe page reader.
- Realtime storage: `backend/internal/adapters/realtime/` (`hub.go`, `listener.go`, `notifier.go`, `presence.go`, `presence_session.go`).

**Shared infrastructure:** `backend/pkg/` (`database`, `telemetry`, `logger`, `middleware`, `graphql`, `limiter`, `buildinfo`), `backend/internal/config/` (`config.go`, `demo.go`, `security.go`, `validation.go`, `import_limits.go`), `backend/internal/demo/` (fixtures for demo mode), `backend/internal/perf/querycount/`.

**Frontend layers:**
- Routes (thin pages): `frontend/src/routes/`. Current pages: `/` (`+page.ts`, `+page.svelte`), `content-library`, `add`, `discover`, `compare`, `declare`, `plan`, `import`, `import/[id]`, `messages`, `messages/[threadId]`, `perspectives`. Root `+layout.svelte` is the Clerk gate or demo-mode shell with guest landing.
- Components: `frontend/src/lib/components/` (feature folders such as `library`, `addContent`, `imports`, `discover`, `declare`, `messaging`, `perspectives`, `plan`, `contentTypes`, `onboarding`, `sourceData`, `webpage`, `charts`, `shadcn/` for UI primitives).
- Content type registry: `frontend/src/lib/contentTypes/` (`registry.ts`, `descriptor.ts`, and one file per type in `descriptors/`: `biblePassage.ts`, `book.ts`, `claim.ts`, `movie.ts`, `webPage.ts`, `website.ts`, `youtubeVideo.ts`).
- Data: `frontend/src/lib/queries/` (per-domain folders: `account`, `bible`, `categories`, `content`, `discover`, `fieldSelection`, `imports`, `messaging`, `metrics`, `perspectives`, `userTodos`, `users`; plus `client.ts`, `keys.ts`, `operationTag.ts`). External search: `frontend/src/lib/services/` (`youtubeApi.ts`, `tmdbApi.ts`, `openLibraryApi.ts`).
- Realtime: `frontend/src/lib/messaging/` (`ws-client.svelte.ts`, `useInboxStream.svelte.ts`, `useThreadStream.svelte.ts`, caches, `optimistic.ts`).
- Auth facade: `frontend/src/lib/auth/`. UI state: `frontend/src/lib/stores/` (`userSelection.svelte.ts`), `frontend/src/lib/theme/`, `frontend/src/lib/fonts/`.

## Data Flow

**GraphQL request:**
1. A hook calls `graphqlRequest()` (`frontend/src/lib/queries/client.ts`), which adds the bearer token and client version and platform headers. Bare `graphqlClient` sends no auth and must not be used in mutation hooks.
2. `server.Middleware` (`backend/internal/server/api.go`) runs CORS, global rate limit, security checks, `auth.Middleware`, per-request dataloaders, timing, and recovery.
3. `auth.Middleware` and `server.AuthenticateWebSocket` (`backend/internal/server/websocket_auth.go`) share one `TokenVerifier` and one `services.IdentityResolver` (also used by the Clerk webhook). The resolver maps or provisions the local user.
4. gqlgen runs `@auth` and `@owner` directives, then the resolver, which calls a service port. The service calls repository ports. Mappers convert GORM models to domain types.

**Content creation:** every create goes through `createContent` in `backend/internal/core/services/content_pipeline.go` (canonical URL, dedupe, build, upsert, already-existed outcome). `backend/internal/adapters/graphql/resolvers/content_create.go` maps the result and errors.

**Perspective metrics:** `PerspectiveMetricsService` (`backend/internal/core/services/perspective_metrics_service.go`) reads through `PerspectiveMetricsRepository`, whose SQL lives in `postgres/perspective_metrics_sql.go` and `perspective_metrics_cte.go`, with list queries in `gorm_perspective_metrics_list.go`. Resolvers in `resolvers/perspective_metrics.resolvers.go`. Frontend: `frontend/src/lib/queries/metrics/` feeds the `/perspectives` page. Aggregates are public-only (see Key Abstractions).

**Import staging:** `ImportService` (`backend/internal/core/services/import_service*.go`) lists a source (channel, person, web page or website, or file) via `ImportSourceLister` or parsers, stages items through `ImportJobRepository`, and imports selected rows in background goroutines bounded by `pkg/limiter` (limits in `backend/internal/config/import_limits.go`). Progress is tracked in `import_progress.go` and `import_listing_progress.go` and streams from `latest_hub.go`. `RecoverInterrupted` marks work cut short by a restart; the design assumes a single server instance.

**Library list:** `frontend/src/routes/content-library/+page.ts` and `frontend/src/routes/+page.ts` prefetch anonymously via `prefetchLibraryList`. `libraryListRequest()` (`frontend/src/lib/queries/content/libraryList.ts`) is the single source of query key and variables.

**Messaging:** graphql-ws client (`frontend/src/lib/messaging/ws-client.svelte.ts`) -> `MessagingService` (`backend/internal/core/services/messaging_service.go`) persists -> `realtime.Hub` broadcasts; `PgNotifier` and `Listener` relay across Postgres LISTEN/NOTIFY -> `useInboxStream` / `useThreadStream` on the client.

**Retention:** message retention (`services/retention.go`, `postgres/gorm_message_retention.go`) and source-data retention (`services/source_data_retention.go`, run by a daily schedule from `services/daily_schedule.go`) are started from `backend/cmd/server/main.go`.

**State Management:** server state in TanStack Query (one module-level `queryClient`); client state in Svelte 5 runes (`*.svelte.ts`); Library URL state in `frontend/src/lib/utils/gridUrlState.ts`.

## Key Abstractions

- **Audience:** `backend/internal/core/domain/audience.go` is the one read, write, and aggregate privacy rule, rendered as SQL only in `backend/internal/adapters/repositories/postgres/audience_sql.go`. Aggregates are public-only: private perspectives never count in aggregates.
- **ErrorKind:** `backend/internal/core/domain/content_errors.go` (`KindOf`) -> `backend/internal/adapters/graphql/resolvers/error_kinds.go` (`kindedError` sets `extensions.code`). Perspective-specific mapping in `resolvers/perspective_errors.go`.
- **Pagination:** `domain.ResolvePage` in `backend/internal/core/domain/pagination.go` plus `listPage` in `postgres/paging.go`, the one cursor-paginator driver.
- **Content facts:** `domain/content_facts.go` and `postgres/content_facts.go` give sort and filter one SQL expression per fact.
- **Perspective validation:** `domain.ValidatePerspective` (in `perspective_contract.go`) serves create and update.
- **Rating-style numeric fields:** use the `valid_integer_range` domain (0 to 10000), per the project rules.
- **Service options:** `NewContentService`, `NewImportService`, `NewPerspectiveService` take `With...` options.
- **Optional services in `server.Deps`:** `ImportService`, `SourceData`, and `PerspectiveMetricsService` may be nil; the related GraphQL fields then report "not configured".
- **Content type descriptor:** `frontend/src/lib/contentTypes/descriptor.ts`; see `.claude/skills/add-content-type/SKILL.md`.
- **Library column:** `frontend/src/lib/utils/libraryColumns/definition.ts`.

## Entry Points

- `backend/cmd/server/main.go`: loads config, opens the DB, wires repositories, services, realtime listener, and retention sweepers. Mounts `/graphql` (WebSocket upgrades bypass the request deadline via `clearDeadlinesForWebsocket`), `/webhooks/clerk`, `/health`, `/ready`, `/version`, and, outside production, the GraphQL playground at `/` and `/debug/db-stats`.
- `backend/cmd/seed-demo/main.go`, `backend/cmd/seed-bible/main.go`: seeders.
- `frontend/src/app.html`, `frontend/src/routes/+layout.svelte` (Clerk gate or demo mode, guest landing, app shell).
- `extension/src/background.ts`: browser extension background script (separate package, `extension/package.json`).

## Error Handling

**Strategy:** sentinel errors in the domain, wrapped with `%w` and matched with `errors.Is`, then mapped to GraphQL error kinds at the resolver boundary.

**Patterns:**
- Sentinel errors in `backend/internal/core/domain/errors.go` and sibling domain files. See `.docs/GO_PATTERNS.md`.
- Client-facing resolver messages are matched by clients: keep them stable and attach a kind via `extensions.code`.
- Panics are recovered by `backend/pkg/middleware/recovery.go`.
- Frontend: `frontend/src/lib/components/LazyLoadError.svelte` for lazy-load failures; `frontend/src/lib/utils/toast.ts` for user-facing messages.

## Cross-Cutting Concerns

**Logging:** `log/slog` via `backend/pkg/logger/`.
**Observability:** OpenTelemetry (`backend/pkg/telemetry/`, `otelgqlgen`, `otelhttp`, `backend/pkg/database/tracing.go`). Faro RUM in `frontend/src/lib/telemetry.ts` and `frontend/src/lib/rum/`.
**Validation:** hand-written in domain and services (`backend/internal/core/domain/*`, `services/sanitize.go`). GraphQL complexity limit and automatic persisted queries are configured in `backend/internal/server/api.go`.
**Authentication:** Clerk (`backend/internal/adapters/auth/`). Demo mode accepts `demo.<persona>` tokens (handled in `backend/internal/adapters/auth/clerk_middleware.go`) and is refused in production.
**Performance:** dataloaders for nested fields; query-count and cache-contract tests (`.docs/QUERY_BUDGET.md`; `backend/internal/adapters/repositories/postgres/query_count_test.go`).

---

*Architecture analysis: 2027-01-01*
