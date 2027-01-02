# Backend: Perspectize Go

Go GraphQL API: gqlgen (schema-first), GORM + pgx, hexagonal architecture.

## Architecture

**Dependencies point inward:** `core/domain` (pure Go) ← `core/ports` (interfaces) ← `core/services` ← `adapters/`; repositories and services are wired in `cmd/server/main.go`, outside-world clients in `internal/assembly/externals.go`. Domain never imports adapters. Layout: [.docs/ARCHITECTURE.md](../.docs/ARCHITECTURE.md); domain rules: [.docs/DOMAIN_GUIDE.md](../.docs/DOMAIN_GUIDE.md); error handling and DB query patterns: [.docs/GO_PATTERNS.md](../.docs/GO_PATTERNS.md).

### Deep Modules

Small interface, lots of work hidden behind it (Ousterhout). Hexagonal decides which way dependencies point; deep modules decides whether each boundary earns its place. Code can be hexagonal yet shallow (a port mirroring every SQL query 1:1, a service method that only calls the repo).

- **One file per domain** — `adapters/graphql/resolvers/{content,perspective,user,category,messaging}.resolvers.go`. Move stubs that `make graphql-gen` drops into `schema.resolvers.go` to the matching domain file.
- **Callers see ports, not structs** — services depend on `core/ports` interfaces; never reach into a repository's SQL helpers.
- **Pull mapping down** — GraphQL model ↔ domain conversion lives once in `adapters/graphql/resolvers/helpers.go` (e.g. `modelToCreatePerspectiveInput`), not inline in each resolver.
- **No pass-through methods** — a service method that only forwards to the repo: give it a rule/validation or call the port directly.

### ORM: GORM (Hex-Clean Separate Model Pattern)

- **Domain models** (`core/domain/`) — zero GORM imports.
- **GORM models** (`adapters/repositories/postgres/gorm_models.go`, `gorm:` tags) ↔ domain via **mappers** (`gorm_mappers.go`); **repositories** (`gorm_*_repository.go`) chain GORM for dynamic queries; **shared helpers**: paging (`paging.go`), sort mapping and enum converters (`helpers.go`).
- **Paged lists go through `listPage` (`paging.go`)**, the one place that drives `gorm-cursor-paginator`. **Pagination gotcha (v2.7.0):** `Paginate()`'s `err` stays nil on a `Find()` failure; only the returned `*gorm.DB`'s `.Error` is set. Always check both: `if err != nil {...}; if pageResult.Error != nil {...}` (#327).
- **Cursor pagination:** opaque cursors, keyset (not OFFSET), whitelist sort columns (SQL injection prevention).

## Configuration

Env vars override `config/config.json` (local, gitignored; copy `config/config.example.json`). `.env.example` names every variable (values blank on purpose); a human fills `backend/.env` ([../.docs/SECURITY.md](../.docs/SECURITY.md)).

**Database is remote and shared (Neon, us-east-1).** No local DB or `make docker-up` is needed for dev; never run migrations against it (see Migrations). `DATABASE_URL` is a Neon **direct** string (no `-pooler`) with `sslmode=require`: the realtime listener uses LISTEN/NOTIFY, which Neon's pooler doesn't support.

**Sevalla build:** Dockerfile builder. Dockerfile path = `backend/Dockerfile`. Docker context = **repo root** (`.`), not `backend`, because the backend imports the sibling `ai-tooling/` module (`replace ../ai-tooling`). What enters the context is controlled by the deny-by-default root `.dockerignore` (only `backend/` + `ai-tooling/`, secrets excluded). CI's `Docker Image` job builds it the same way and fails if secret files or `frontend/` leak into the build stage.

**CORS** is in the API middleware chain (`internal/server/api.go`, options from `server.CORSOptions()`); origins come from `CORS_ORIGINS` (`internal/config/security.go`, comma-separated), defaulting to `*`. CORS must stay **before** the rate limiter, or a 429 has no CORS headers and the browser reports it as a CORS error (#586). Set it to the frontend origin in every deployed environment. `AllowedHeaders` must list every custom header the frontend sends (`traceparent`, `tracestate`, `X-Client-Version`, `X-Client-Platform`) or browser preflight rejects the request. `TimingAllowOrigin` (`internal/server/timing_allow_origin.go`) sends `Timing-Allow-Origin` for the same origins, so the browser can report response sizes; it sits right after CORS, before the limiter, for the same reason.

## GraphQL

Schema-first in `schema.graphql`: edit schema → `make graphql-gen` → implement resolvers in the per-domain file → wire to services.

**Even a comment-only edit to `schema.graphql` needs `make graphql-gen`:** `generated.go` embeds the schema text.

**`make graphql-gen` always ends with a colliding `schema.resolvers.go`.** `gqlgen.yml` uses `layout: follow-schema`, so gqlgen writes every resolver into one `resolvers/schema.resolvers.go`, which redeclares the per-domain ones (`method Resolver.Content already declared` / `contentResolver redeclared in this block`). `generated.go` and `models_gen.go` were already written, so the regeneration happened. Recover: **diff the stray file first** (a new field's stub, with its exact signature, is in there and belongs in the per-domain file), then `rm internal/adapters/graphql/resolvers/schema.resolvers.go` and rebuild. Keep the `rm` out of the Makefile for that reason. Real fix: split `schema.graphql` per domain.

**"undefined" or "not enough arguments" from the editor's language server after a regeneration is usually stale:** it lags `generated.go`. `go build ./...` decides; don't act on such a diagnostic without it.

**A new query/mutation arg lands positionally** in the regenerated signature, wherever it sits in the schema's arg list. Copy the signature verbatim from the stray stub; never hand-guess param order.

**`make graphql-gen` after a Go upgrade:** `export data version N is greater than maximum supported version` means `golang.org/x/tools` is too old. `go get golang.org/x/tools@<newer>`, then `go mod tidy` (Go 1.27 needs ≥ v0.51.0); confirm regeneration leaves `generated.go` unchanged.

**Schema shape conventions:** timestamps and dates are `String` (ISO; no Date scalar). Lists return `Paginated<X> { items, pageInfo, totalCount }` and take `first`/`after`/`last`/`before`/`sortBy`/`sortOrder`/`includeTotalCount`/`filter` (see `perspectives`). Owner-only writes are `create<X>(input)` / `update<X>(input)` with `@auth` and `delete<X>(id: ID!): Boolean! @auth`, ownership enforced in the service and the SQL (see Gotchas).

## Testing

- **Integration tests `t.Skip()` when the DB is unavailable**, so a green run without `DATABASE_URL` may have tested nothing. In a cloud session: `pg_ctlcluster 16 main start`, migrate a **local** `testdb` (never the shared Neon DB), then `DATABASE_URL=postgres://…/testdb go test -p 1 ./...`. Locally, use a throwaway database on the demo stack (`postgres://demo:demo@localhost:5434/<db>?sslmode=disable`, migrated by hand with the repo's `migrate` binary, never the Neon URL); confirm with `-v` that DB tests PASS rather than SKIP.
- **The Makefile exports the whole local env file to every target,** so `make test-coverage` runs the tests with its `DATABASE_URL`, the shared Neon DB. Use `go test` with a throwaway database instead.
- **Build-tagged harnesses rot.** `perf`-tagged code isn't compiled by `go build/test ./...`; CI runs `go vet -tags perf ./internal/perf/...`. Run it after changing `NewResolver` / `dataloader.Middleware` signatures.
- **CI runs Postgres 17; the compose files run 18,** which reports a `RESTRICT` violation as `23001`, not `23503`. A branch on `23503` for deletes can pass CI and miss on 18.
- **Env isolation:** tests that load config clear env vars with `t.Setenv("KEY", "")` (see `clearConfigEnvVars` in `test/config/config_test.go`).
- **Adding a method to a port interface** breaks every mock implementing it; update the mocks under `test/` and the in-package fakes (`internal/**/*_test.go`).
- **Mutation testing:** `make mutate-diff` (changed lines, same settings as CI) / `make mutate` (whole backend), never bare `gremlins`: the targets pin the version and keep `DATABASE_URL` and the local env file away from the tests. Never set `integration: true` in `.gremlins.yaml`; it turns off test selection and schemata. Run on an idle machine: a flaky test failing mid-run counts as a catch. `Killed: 0, Lived: 0` means nothing was mutated.
- **Gremlins in CI** skips a PR with no `.go` diff, so green on a workflow-only change proves nothing (use a probe commit). `exclude-files` is a Go regex without lookahead, so flags can't scope a run to one file.
- **`scripts/arch-check.sh`:** its query-count gate compares committed changes, so run it on the committed tree (a method moved to a new file counts as new). `go-arch-lint` skips the deep scan silently if built with an older Go than the repo's, and prints no deep-scan results while any import violation remains.
- **Cloud sandbox:** `go: no such tool "covdata"` → `go build -o "$(go env GOROOT)/pkg/tool/linux_amd64/covdata" cmd/covdata`. Gremlins fills the Go build cache fast; `go clean -cache` before a long run if disk is tight.

## Query budget (REQUIRED for DB-touching changes)

Every repository method, service method or resolver that touches the DB asserts its SQL statement count in a test, so a regression fails CI. Use `internal/perf/querycount` (GORM-callback counter; works with go-sqlmock and real Postgres): `c := querycount.Attach(t, db)` … `c.AssertExactly(t, 1)`.

- Batch methods (`...ByIDs`, `Aggregate...`): same count for 1 and 50 inputs; empty input issues 0. List queries: the page (+ count only when `includeTotalCount`).
- A GraphQL field loading per-parent data goes through a dataloader (`adapters/graphql/dataloader`), with a loader test proving N loads → 1 service call.
- Set the budget to what the path costs **today**, not a generous ceiling.
- Reject in review: a repo/service call inside a loop over results, a `Preload` the caller never reads, the same lookup in both middleware and resolver.
- **Whole-request round trips are pinned in `test/roundtrips`** (real middleware, gqlgen, services and GORM against Postgres). A new or changed GraphQL operation gets a count there; `RT_MEASURE=1` prints each statement instead of failing. Opt-in harness: `go test -tags perf ./internal/perf/`.
- Batch lookups use `= ANY(CAST(? AS bigint[]))` with `intsToArray`, so pgx's statement cache hits for any batch size; `querycount` SQL matchers expect that form, not `IN (`.
- **Writes:** GORM runs with `SkipDefaultTransaction` (no BEGIN/COMMIT around a single statement). Use `clause.Returning{}` instead of re-reading the row. Enforce ownership in the `UPDATE`/`DELETE` WHERE clause and read the row only on a zero-row miss to tell not-found from forbidden. Never `Save()` behind a scoped WHERE: its zero-row fallback is an upsert.
- **Cached repositories** (`adapters/repositories/cached/`) wrap small, rarely written, widely read tables (users, categories): id-keyed TTL cache, injected clock, generation counter; writes refresh their entry from the `RETURNING` row. Use the same shape for new lookup tables.

Full table and examples: [.docs/QUERY_BUDGET.md](../.docs/QUERY_BUDGET.md).

## Adding a New Feature

Order: domain model (`core/domain/`) → repository port (`core/ports/repositories/`) → service (`core/services/`) → repository impl (`adapters/repositories/postgres/`) → `schema.graphql` + `make graphql-gen` → resolver in the per-domain file (see GraphQL) → wire in `cmd/server/main.go` (a new outside-world client instead goes in `internal/assembly/externals.go`, with a case in `externals_test.go`) → tests in `test/services/`, `test/repositories/`.

**A feature that bounds work (worker count, concurrency cap, batch size, pool) gets a measured limit, not a guessed one:** make it a setting, find the max by the ramp in [.docs/CAPACITY_TESTING.md](../.docs/CAPACITY_TESTING.md), ship half as the initial default, and update the feature's row in [.docs/CAPACITY_REGISTER.md](../.docs/CAPACITY_REGISTER.md). Measure against the deployed process's CPU and memory limits, not your dev machine's (register section 1). Never run **write** load (imports, mutations) against the shared Neon database; the read-only k6 ramp in `backend/perf/k6/` is existing practice.

## Gotchas

**Read [../.docs/GQLGEN.md](../.docs/GQLGEN.md) before** using JSON scalars, `extraFields`, directive args, the gqlgen test client or tuning JSON encoding.

**Perspective privacy is enforced in the service, and the resolver adds the content check:** `PerspectiveService.GetVisible(viewerID, id)` answers `ErrNotFound` unless `domain.Audience.ReadableBy` allows the viewer (public, or owned by them). `PerspectiveByID` calls it, then hides a perspective whose content the viewer can't read. `PerspectiveService.GetByID` has no visibility check and is for callers that authorize by other means (ownership before update/delete). Read paths in code that calls services directly (e.g. the in-process Jeeves data adapter) must use `GetVisible`, or re-check with `Audience`. `ListPerspectives` scopes rows in the repository (`RestrictToPublicOrOwner` or `Scope`) and is only safe with `ViewerID` set.

**Owner-only mutations need a guard at every layer, not just `@owner`.** Re-derive the actor in the resolver via `auth.RequireAuth(ctx)` (never trust a client-supplied user ID), pass it to the service (e.g. `Delete(ctx, id, actorUserID)`) which returns `domain.ErrForbidden`, and scope the SQL (`WHERE user_id = ? AND id = ?`). See `deletePerspective`. `updatePerspective`/`deletePerspective` deliberately skip `@owner` (its lookup was a duplicate round trip); the service check plus owner-scoped SQL guard them, with the same not-found / access-denied split. A non-owner hitting someone else's **non-PUBLIC** perspective gets "resource not found", not "access denied", so the ID isn't confirmed (matches `perspectiveByID` returning null).

**The owning user's column is always `user_id`** (FK `users(id)`). Other related users (participants, assignees) go in their own join table, not a second column.

**User-visible, user-owned rows carry `privacy`** (`PUBLIC` / `PRIVATE`, default `PUBLIC`, reusing `domain.Privacy`). List reads return public OR the viewer's own rows (`ViewerID` + `RestrictToPublicOrOwner`); a by-id read returns `null`, not an error, for someone else's private row. Details: [.docs/DOMAIN_GUIDE.md](../.docs/DOMAIN_GUIDE.md#privacy).

**A model-bound schema field with no resolver is always null.** When `gqlgen.yml` binds a type to a Go model lacking the field (e.g. `Perspective.user`), gqlgen silently resolves null. Add `resolver: true` for that field and resolve it through a dataloader.

**gqlgen passes defaults as non-nil pointers:** `first: Int = 10` arrives as a pointer to `10`, not `nil`; tests expect the default.

**Metric cardinality:** any metric attribute whose value comes from request input (operation name, client version/platform) goes through `telemetry.BoundedSet` (`pkg/telemetry/bounded.go`).

**GORM tracing is in-house** (`pkg/database/tracing.go`). Don't add `gorm.io/plugin/opentelemetry` (it pulls ClickHouse + MySQL drivers into the binary). SQL spans are named `"<VERB> <table>"` (e.g. `SELECT content`).

**Draft or imported markers on a perspective** go in `labels` or `customFields`.

**A cancelled context is not a failed job.** Check `ctx.Err()` before recording a failure, or a deploy that lands mid-run raises a false alert.

**go-chi/cors adds `Vary: Origin` itself;** another middleware that varies on `Origin` adds it only if no `Vary` value names it.

### Enum & ID Handling (REQUIRED)

**Bind enums with gqlgen model binding; never write switch statements for enum conversion.**

- Domain enums are typed strings with UPPERCASE values (`SortOrderAsc SortOrder = "ASC"`), bound under `models:` in `gqlgen.yml` to `github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain.<Type>`.
- DB-stored enums: lowercase ↔ UPPERCASE converters in the repository. The column is lowercase `text`, `NOT NULL`, defaulted, and `CHECK (col IN (...))`-constrained (see `000018_harden_perspective_privacy`).
- New enum checklist: UPPERCASE constants → bind in `gqlgen.yml` → DB converter if stored → `make graphql-gen`.
- Filter/input ID fields use the `IntID` scalar (`pkg/graphql/intid.go`), not `ID` + `strconv.Atoi`. Top-level query/mutation ID params (e.g. `contentByID(id: ID!)`) still use `strconv.Atoi`.

## Go Version Management

`go.mod` pins the version; never hardcode one elsewhere. **Read [../.docs/GO_TOOLCHAIN.md](../.docs/GO_TOOLCHAIN.md) before** upgrading Go or changing the module path.

## Migrations

**Never run `make migrate-up` / `make migrate-down` (or `migrate ... up/down`) during dev or verification.** `DATABASE_URL` / the Makefile default is the **shared Neon database**. Nothing on Sevalla or in CI applies migrations (no runner in `cmd/server`, no CI step, no pre-deploy hook; the image's `/migrations` dir is never executed); they're applied **manually per environment** at rollout. The only safe local Postgres is the isolated demo stack (`make demo-up` from repo root, port 5434, own volume; start Docker with `colima start`).

- Migration work = write + review the SQL (`make migrate-create`). The PR states it needs a manual `migrate up` per environment; the `Migration labels` workflow tags it `migrations-unapplied`, swapped for `migrations-applied` by hand once applied everywhere (`.docs/PR_WORKFLOW.md` → Migration labels). Applying one (default `up 1`, snapshot first): [.docs/MIGRATION_ROLLOUT.md](../.docs/MIGRATION_ROLLOUT.md).
- **Numbering:** find the next number with `ls migrations/ | tail -5` (plan-specified numbers may be stale). Numbers on open PRs are **provisional**: don't renumber around other in-flight branches; rename to the next free number on `main` as the last step before merging (golang-migrate won't run with two files sharing a version on `main`). `check-migration-number-before-apply` still on a PR means that rename is due.
- Prefer idempotent DDL (`DROP CONSTRAINT IF EXISTS` before `ADD`, `UPDATE ... WHERE col IS NULL` before `SET NOT NULL`) so a migration is safe on a fresh DB or one patched out of band.

**JSONB convention:** optional JSONB columns are **nullable with no default**. NULL means unset, and a row that never uses the column stores nothing. Don't write `DEFAULT '{}'` (or `'[]'`) on a new column. Go reads NULL as empty, and an explicit clear writes NULL (see `ClearCustomFields`). Structural columns that must always hold a value (e.g. `user_onboarding`) are the exception and keep `NOT NULL DEFAULT`.

**FK delete behavior depends on the FK's kind** (the "All FKs use ON DELETE RESTRICT" comment in `000006` predates the exceptions):
- Ownership FKs to `users` and FKs to `content` **block** (explicit `ON DELETE RESTRICT` for new ones). `UserService.Delete` reassigns owned rows to the `[deleted]` sentinel first, so a new user-owned table needs a `ReassignByUser` call there (messaging isn't covered yet: #574).
- Optional pointers use **`SET NULL`** (`primary_category_id`, `primary_perspective_id`).
- Child rows of an aggregate use **`CASCADE`** (messaging tables → `message_threads`).

## Agent Delegation

Backend subagents: `go-backend`, `graphql-designer`, `db-migration`, `code-reviewer`, `test-writer` (`.claude/agents/`); architecture decisions stay in the main session. Each agent's model is set in its `model:` frontmatter; don't override it with the Agent tool's `model` parameter.

## Architecture rules (enforced: `scripts/arch-check.sh`, CI step "Architecture rules")

`.go-arch-lint.yml` is the allow-list of package edges (B1 core imports no adapters or gorm; B3 adapters import only domain/ports, never each other or `internal/demo`). Pattern checks add B2 (mutation resolvers derive the actor, `@auth` on every mutation), B5 (`Paginate()` callers check `pageResult.Error`), B6 (service writers take the actor), B7 (no `time.Now()` in services/repositories: inject a clock), B8 (wrap with `%w`; never branch on error text), B4 (a new repository method ships a `querycount` test; diff gate).

- **Baselined violations** are in `.arch-baseline.txt`; **files over 500 lines** have a ceiling in `.size-ceilings.txt` (tests exempt). Both may only shrink. Never add a line to either to make a check pass; fix the code.
- **Off-limits:** don't add code to a file listed in `.size-ceilings.txt` or to one named in `.arch-baseline.txt`. Put new code in a new file in the same package (a new `_<topic>.go` beside it).
- After fixing a baselined violation run `scripts/arch-check.sh --update` and commit the smaller baseline.
## Self-Verification

**`go run ./cmd/server` does not hot-reload.** Before manual browser verification, confirm the process on :8080 postdates your changes (`lsof -i :8080`, `ps -p <pid> -o command`) or restart it; use `make dev` (air) for hot-reload.
