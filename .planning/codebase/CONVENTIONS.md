# Coding Conventions

**Analysis Date:** 2027-01-01

Two stacks: Go backend (`backend/`) and SvelteKit/Svelte 5 frontend (`frontend/`). Repo-wide rules (dead code) are in `CODING_STANDARDS.md`. Stack rules are in `backend/AGENTS.md` and `frontend/AGENTS.md`; Go error/DB patterns are in `.docs/GO_PATTERNS.md`. Read the stack file before editing in that stack.

## Naming Patterns

**Files (backend):**
- Go snake_case, one file per domain: `backend/internal/core/services/perspective_service.go`, `backend/internal/adapters/repositories/postgres/gorm_perspective_repository.go`, `gorm_mappers.go`.
- Resolvers: one file per domain under `backend/internal/adapters/graphql/resolvers/<domain>.resolvers.go` (content, perspective, user, user_todo, category, messaging, import). `make graphql-gen` drops new stubs into `schema.resolvers.go`; move them into the domain file and delete the stray file.
- Tests: `<name>_test.go`, split by topic suffix (`perspective_service_update_test.go`, `content_service_limits_test.go`, `*_bench_test.go`). See `TESTING.md` for where tests live.
- Migrations: `backend/migrations/0000NN_description.{up,down}.sql`; run `ls backend/migrations | tail -5` for the next number.

**Files (frontend):**
- Svelte components PascalCase (`frontend/src/lib/components/FilterChips.svelte`); feature folders lowercase or camelCase (`library/`, `messaging/`, `addContent/`, `shadcn/`).
- Utilities camelCase `.ts` (`frontend/src/lib/utils/gridUrlState.ts`). A few older ones are hyphenated (`frontend/src/lib/utils/grid-config.ts`, `grid-theme.ts`); do not rename them, and use camelCase for new files.
- Hooks: `useX.ts` in the domain folder under `frontend/src/lib/queries/<domain>/` (e.g. `frontend/src/lib/queries/perspectives/useCreatePerspective.ts`). GraphQL documents live in that folder's `index.ts`.
- Modules that use runes outside a component MUST be `*.svelte.ts` (`frontend/src/lib/theme/store.svelte.ts`).

**Go identifiers:** exported PascalCase, unexported camelCase; short receivers; mock function fields named `xxxFn`. Domain enums are typed UPPERCASE strings (`SortOrderAsc SortOrder = "ASC"`); stored enums are lowercase text with repository converters.

**TS identifiers:** camelCase functions and variables, PascalCase types, SCREAMING_SNAKE for GraphQL documents and constants (`CREATE_PERSPECTIVE`).

**DB:** the owning user column is `user_id`. User-owned visible rows carry `privacy` (`PUBLIC`/`PRIVATE`). Rating-style numerics use the `valid_integer_range` domain (0-10000); reuse it for any new "how much" field. Optional JSONB is nullable with no default.

**GraphQL schema** (`backend/schema.graphql`): timestamps are `String` (ISO); lists return `Paginated<X> { items, pageInfo, totalCount }`; owner writes are `create<X>`/`update<X>` with `@auth` and `delete<X>(id: ID!): Boolean! @auth`. Filter and input IDs use the `IntID` scalar (`backend/pkg/graphql/intid.go`).

## Code Style

**Formatting:**
- Go: `gofmt` is mandatory. The CI Build job fails on any `gofmt -l .` output.
- Frontend (`frontend/.prettierrc`): tabs, single quotes, trailing commas `all`, `printWidth: 120`, Svelte files via `prettier-plugin-svelte`. Run `pnpm run format` / `pnpm run format:check` in `frontend/`.
- `make install-hooks` (run in `backend/`; sets `core.hooksPath` to the repo-root `.hooks/`) enables auto-format on commit (`.hooks/pre-commit`: gofmt for Go, prettier for frontend files).

**Linting:**
- Go: `golangci-lint` v2 with `backend/.golangci.yml`: the `standard` set plus gocritic, revive, misspell (US spelling), prealloc, unconvert, nilerr. Run `make lint` in `backend/`. No CI workflow runs it.
- Go dead code: `make deadcode` in `backend/` (`go tool deadcode`, report-only). A function is live only with a non-test caller; do not rely on golangci's `unused` linter for this.
- Backend architecture: `backend/.go-arch-lint.yml` defines allowed package edges (core imports no adapters or GORM; adapters import only domain and ports, never each other). Rules B1-B8 are documented in `backend/AGENTS.md`.
- Frontend architecture rules, not a style linter: `frontend/eslint.config.js` (run `pnpm run lint:arch`). Rules:
  - F1: components use `useX` hooks, not `createQuery`, `createMutation` or `useQueryClient` from `@tanstack/svelte-query`.
  - F2: components never import the GraphQL transport (`graphqlRequest`, `graphqlRequestAnonymous`, `graphqlClient`).
  - F3: use `isPending`, not `isLoading`.
  - F4: no raw hex/rgb colours in UI.
  - F5: `svelte-clerk` is imported only in `frontend/src/lib/auth`.
  - F6: query keys come from `queryKeys` (`frontend/src/lib/queries/keys.ts`); never clear the whole cache.
  - F7: no import cycles (`frontend/.dependency-cruiser.cjs`).
  - F8: `src/lib` never imports `src/routes`; non-component `lib` code never imports components.
- Known violations live in `frontend/eslint-suppressions.json` and `frontend/.dependency-cruiser-known-violations.json`. Both may only shrink; never add a suppression to get green.
- Frontend file size: source files over 500 lines may not grow (ceilings in `frontend/.size-ceilings.txt`; tests are exempt). Put new code in a new file beside the large one and import it.
- The CI gate is `frontend/scripts/arch-check.sh` (ESLint rules, cycles, size ceilings), run by `frontend-test.yml`.
- Type checking: `pnpm run check` (`svelte-check --tsconfig ./tsconfig.json --tsgo`), which CI runs.
- Unused frontend exports: `pnpm run lint:unused` (knip, report-only).
- Duplication: `pnpm run test:duplication` (jscpd, report output).

**Colours:** the pre-commit hook blocks new raw hex/rgb literals in `frontend/src/lib/components/*.svelte` (top level only) and `frontend/src/lib/utils/formatting.ts`. Use `--color-*` theme tokens (`frontend/src/app.css` `@theme`). Allowlist a line with a same-line `hex-ok: <reason>` comment.

**Svelte 5:** runes only.
```svelte
<script lang="ts">
	let { data, children } = $props();
	let count = $state(0);
	let doubled = $derived(count * 2);
</script>
<button onclick={handler}>{@render children()}</button>
```
- Derive with `$derived`, not `$effect`. Copy reactive values to a local `const` before using them in timers or awaits. Do not write then read back the same `$state` in an effect.
- Icons: `import XIcon from '@lucide/svelte/icons/x'`. shadcn primitives live in `frontend/src/lib/components/shadcn/` (not `ui/`) and are exported from its barrel `shadcn/index.ts`.
- Auth: use `useAuthState()` (`#lib/auth/useAuthState`), `getAuthToken()` (`#lib/auth`) and `components/auth/*` (`AuthShow`, `SignInTrigger`, `UserMenu`). Components never import `svelte-clerk` directly.
- User HTML: `sanitizeHtml` (`frontend/src/lib/utils/sanitize.ts`) through `frontend/src/lib/components/SafeHtml.svelte`. Change `backend/internal/core/services/sanitize.go` together with it.

## Import Organization

**Go:** stdlib, then third-party and module imports (`github.com/CodeWarrior-debug/perspectize/backend/...`). Services import ports (`core/ports/...`), never repository structs.

**TypeScript:** packages first, then project modules.
```ts
import { createMutation, useQueryClient } from '@tanstack/svelte-query';
import { graphqlRequest } from '../client'; // inside a queries/ folder
import { LIST_CONTENT } from '#lib/queries/content/index.js'; // from elsewhere
```

**Path Aliases:**
- `#lib/*` maps to `frontend/src/lib/*` (`package.json` `imports`, mirrored in `tsconfig.json` `paths`). Do not write `$lib`.
- Write TS modules with a `.js` extension in imports (`'#lib/queries/client.js'`, `'#lib/queries/users/useMe.svelte.js'`). `.svelte` components keep `.svelte`.
- SvelteKit modules are `$app/*`; the environment module is `$app/env`.

## Error Handling

**Backend:**
- Sentinels live in `backend/internal/core/domain/errors.go`. Specific sentinels wrap general ones (`ErrContentNotFound` wraps `ErrNotFound`; `ErrUsernameTaken` wraps `ErrAlreadyExists`). Branch with `errors.Is` or error kinds, never on error text.
- Wrap with `%w`: `fmt.Errorf("%w: user_id must be a positive integer", domain.ErrInvalidInput)`. Use `domain.Unavailable(msg)` for upstream or client outages.
- Repositories translate `gorm.ErrRecordNotFound` to `domain.ErrNotFound` and wrap the rest.
- Client error codes: classify with `domain.KindOf` (`backend/internal/core/domain/content_errors.go`) and return `kindedError(msg, kind)` (`backend/internal/adapters/graphql/resolvers/error_kinds.go`), which sets `extensions.code`. Per-operation mappers sit in `resolvers/perspective_errors.go`. Log unclassified failures with `slog.Error`.
- Owner-only writes: `auth.RequireAuth(ctx)` in the resolver, the actor is passed to the service (`ErrForbidden`), and SQL is scoped `WHERE user_id = ? AND id = ?`.
- Writes use `clause.Returning{}`; never `Save()` behind a scoped WHERE.

**Frontend:**
- Mutation hooks call `graphqlRequest()` (`frontend/src/lib/queries/client.ts`), never the bare `graphqlClient`, which sends no auth header.
- Toasts come from `svelte-sonner`. Perspective failures go through `reportPerspectiveError` (`frontend/src/lib/queries/perspectives/perspectiveErrors.ts`), which reads `extensions.code` first and falls back to message matching. Components save through `usePerspectiveSave`; the create and update hooks are internal to it.
- Optimistic updates roll back in `onError`. Branch on `isPending`, not `isLoading`.

## Logging

**Framework:** `log/slog` (setup in `backend/pkg/logger/`). Frontend telemetry goes through Faro/OTel (`frontend/src/lib/telemetry.ts`).

**Patterns:** key/value pairs; use the context variant when a `ctx` exists:
```go
slog.WarnContext(ctx, "failed to resolve wikipedia url for category", "qid", input.QID, "error", err)
```
Metric attributes built from request input go through `telemetry.BoundedSet`.

## Comments

**When to Comment:** explain the code as it stands, and why. Do not cite ticket, PR or issue numbers, and do not narrate change history; that belongs in the commit message. The pre-push hook (`.hooks/pre-push`, scanned by `.hooks/comment-history-scan.sh`) rejects such comments. Mark an intentional exception with a same-line `history-ok: <reason>`. Temporary learning notes use `*TEMP*` so they are easy to grep and remove.

**JSDoc/TSDoc:** `/** */` on modules, exported functions and types, stating the contract (see `frontend/src/lib/queries/content/contentCreatedEviction.ts`). Go: doc comments on exported identifiers and a `// Package x ...` comment per package.

## Function Design

**Size:** deep modules: a small interface with the work hidden behind it. No pass-through service methods or wrapper components.

**Parameters:** Go takes `ctx context.Context` first; services take input structs. TS hooks take plain values, or a getter for reactive values (`usePerspectiveSave(() => ({ userId, contentId }))`).

**Return Values:** hooks hide cache wiring. TanStack Query uses `createQuery(() => ({...}))`, read without `$`. Query keys come from `queryKeys` and mirror every variable the `queryFn` sends. Choose `staleTime` on purpose (default `0` refetches on every mount).

**Mutations:** evict exactly what changed (affected lists, details, aggregates). Never invalidate a root key such as `queryKeys.all` "to be safe". Account changes evict through the allowlist in `frontend/src/lib/queries/account/userScoped.ts`.

## Module Design

**Backend (hexagonal):**
- `core/domain` (no GORM or adapters), `core/ports`, `core/services`, `adapters/*`. GORM models are separate from domain models, with mappers.
- Outside-world adapters are chosen in `backend/internal/assembly/externals.go`; `backend/cmd/server/main.go` wires the rest.
- Enums and IDs bind through `backend/gqlgen.yml`; no hand-written enum switches. GraphQL-to-domain mapping goes in `resolvers/helpers.go`.
- A new repository port method requires updating every mock that implements the port.

**Single-definition modules (extend these; do not copy their rules):**

| Concern | Location |
|---|---|
| Read/write/aggregate audience | `backend/internal/core/domain/audience.go`, `backend/internal/adapters/repositories/postgres/audience_sql.go` |
| Perspective validity | `backend/internal/core/domain/perspective_contract.go` |
| Content creation | `backend/internal/core/services/content_pipeline.go` (a `contentCreation` spec per type) |
| Cursor paging | `listPage` in `backend/internal/adapters/repositories/postgres/paging.go` with a `domain.ResolvePage` window; do not drive the paginator directly |
| Content-type facts (UI) | `frontend/src/lib/contentTypes/registry.ts` (`descriptorFor`), `frontend/src/lib/contentTypes/descriptors/` |
| Library columns | `LIBRARY_COLUMNS` in `frontend/src/lib/utils/libraryColumns/index.ts` (shape in `definition.ts`); other column lists derive from it |
| Eviction after a create | `evictAfterContentCreated` in `frontend/src/lib/queries/content/contentCreatedEviction.ts` |
| Grid theme | `frontend/src/lib/utils/grid-theme.ts` (`GRID_THEME_PARAMS`); grid colours come from theme tokens |

**Barrel files:** one folder per domain in `frontend/src/lib/queries/` with an `index.ts` and its hooks. `frontend/src/lib/components/shadcn/index.ts` is the component barrel.

---

*Convention analysis: 2027-01-01*
