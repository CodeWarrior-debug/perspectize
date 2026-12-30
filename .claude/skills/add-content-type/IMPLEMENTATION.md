# Implementing a content type

Answer [DECISIONS.md](DECISIONS.md) first. Content types use a **discriminator pattern**: one `Content` table/type with a `contentType` field, and type-specific metadata in the `response` JSONB column, so most types need **no new table**.

Movie is the fullest example to copy for an external-API type; `WEB_PAGE` for a fetched-page type. Placeholder below: `PODCAST`.

## Key files by layer

Backend paths are under `backend/`, frontend paths under `frontend/src/lib/`.

| Layer | File | Purpose |
|-------|------|---------|
| Domain | `internal/core/domain/content.go` | `ContentType` enum, `Content` struct |
| Domain | `internal/core/domain/pagination.go` | `ContentSortBy`, `ContentFilter` |
| Domain | `internal/core/domain/content_facts.go` | JSONB paths for facts shared across types (published date, site, author) |
| Ports | `internal/core/ports/services/` | Client interface (`{type}_client.go`), `content_service.go` |
| Adapter | `internal/adapters/{type}/` | External API or page client (new directory) |
| Schema | `schema.graphql` | Enums, `CreateContentInput`, per-type input, filters |
| Service | `internal/core/services/content_service.go`, `content_pipeline.go` | `CreateFrom…`, shared create pipeline, refresh and import registries |
| Repository | `internal/adapters/repositories/postgres/helpers.go` | Sort rules |
| Repository | `internal/adapters/repositories/postgres/content_filter.go`, `gorm_content_repository.go` | Filter conditions, search |
| Repository | `internal/adapters/repositories/postgres/gorm_models.go` | Read-only sort-key fields |
| Resolver | `internal/adapters/graphql/resolvers/content_create.go` | Create dispatch and error messages |
| Resolver | `internal/adapters/graphql/resolvers/helpers.go` | `domainToModel` |
| Wiring | `internal/assembly/externals.go` | Real, demo and unconfigured clients |
| Frontend registry | `contentTypes/registry.ts`, `contentTypes/descriptor.ts`, `contentTypes/descriptors/` | Label, add label, icon, `refreshable`, `addFlow`, `isVideo` |
| Frontend types | `queries/content/index.ts` | `ContentType` union, `ContentItem`, GraphQL documents |
| Frontend hooks | `queries/content/useAdd….ts` | Create mutation hook (model: `useAddMovie.ts`) |
| Add form | `components/AddContentPopover.svelte`, `components/addContent/useAddContent.svelte.ts`, `components/addContent/AddContentFields.svelte` | Shared by the header popover and the `/add` page |
| Detection | `utils/detectContentType.ts`, `utils/{type}.ts` | Autodetect and input validation |
| Columns | `utils/libraryColumns/` (`LIBRARY_COLUMNS`) | Source of truth for columns: sort, filter, views, field fragments |
| Item cell | `utils/libraryItemCellRenderer.ts` | Thumbnail and title |
| Formatting | `utils/{type}Formatting.ts` (e.g. `movieFormatting.ts`), `utils/formatting.ts` | Value getters and formatters |
| Surfaces | `components/ContentDetailsModal.svelte`, `components/library/LibraryCardList.svelte` | Details view, mobile cards |

`formatting.ts`, `ContentDetailsModal.svelte` and `ContentLibrary.svelte` have line ceilings (`frontend/.size-ceilings.txt`) that may only shrink: put new code in a file beside them.

## Backend

### Step A: Domain

1. Add the constant in `content.go`:
   ```go
   ContentTypePodcast ContentType = "PODCAST"
   ```
2. Add any new sort fields in `pagination.go` (`ContentSortBy…`). Some exist already (e.g. `AUTHOR`).

A new enum value needs no migration ([Decision 9](DECISIONS.md#decision-9-source-terms-and-liability)).

### Step B: External adapter (if applicable)

Create `backend/internal/adapters/{type}/` (client, parsing, `testdata/` fixtures) and define its port in `internal/core/ports/services/`. Keep search and trending as separate ports from the metadata client, as `movie_client.go` does, so existing mocks are unaffected.

### Step C: GraphQL schema

In `backend/schema.graphql`:

1. Add `PODCAST` to `enum ContentType` (and any new value to `enum ContentSortBy`).
2. Add the type's input and **one field on `CreateContentInput @oneOf`**. Create goes through the `createContent` mutation; the `createContentFrom…` mutations are deprecated, so do not add one.
   ```graphql
   input CreateContentFromPodcastInput { url: String! }
   # inside input CreateContentInput @oneOf
   podcast: CreateContentFromPodcastInput
   ```
3. If columns need a typed payload, add a per-type field on `Content` (as `movie`, `book`, `webPage`).
4. Run `make graphql-gen` in `backend/`. It always ends with a colliding `schema.resolvers.go`; follow the recovery in [backend/CLAUDE.md](../../../backend/CLAUDE.md).

### Step D: Service method

Add `CreateFromPodcast(ctx, url, userID)` (and declare it on the service port). Build it on the shared pipeline, `s.createContent(ctx, contentCreation{…})` in `content_pipeline.go`, never a hand-rolled `GetByURL` + `Create`. This applies to types with a canonical URL (Steps C, D and F). A type with no URL has nothing to dedupe on: follow Claim, which has its own `createClaim` mutation, calls `repo.Create` directly and has no `CreateContentInput` field.

- `canonical`: parse and validate the input, return the stored URL. Wrap errors in domain sentinels so the resolver can map them.
- `build`: fetch metadata and shape the unsaved `domain.Content`. Policy checks run here, before any write (`domain.ErrContentNotAllowed`).
- `precheck`: skip the fetch when the URL is already saved. `refreshOnConflict`: refresh the stored row on a lost race.

The pipeline supplies dedupe, the upsert, `ImportJobID` and `ErrAlreadyExists` (returned **with** the existing row). Also:

- A type refreshable from its source adds an entry to `refreshers`.
- An importable type adds an entry to `importCreators`.
- A length goes in `Length` (seconds) with `LengthUnits` and `LengthDisplay` (source and precision).

### Step E: Sort rules

For each sortable JSONB field:

1. Add a case to `contentSortRule` in `helpers.go`, returning one `paginator.Rule` with `Key`, `Order`, `SQLRepr` and a `NULLReplacement` **per direction**, so unknowns sort last both ways.
2. Map the `Key` to a column alias in `computedSortColumns` in `helpers.go`.
3. Add a read-only pointer field to `ContentModel` in `gorm_models.go`, whose **name equals the `Key`** and whose column tag equals that alias:
   ```go
   EpisodeNumber *int64 `gorm:"column:episode_number_sort;->;-:migration"`
   ```

The paginator builds the cursor from that field. An ignored (`gorm:"-"`) or never-selected field encodes a zero value, and page 2 repeats page 1.

### Step E2: Filters (every filterable column)

Skipping this step is how Movie shipped without filters. Per filterable column:

1. Add the field(s) to `ContentFilter` in `schema.graphql` (e.g. `genreContains`, `minX`/`maxX`, `xAfter`/`xBefore`, `x: [String!]`) and to `ContentFilter` in `pagination.go`; run `make graphql-gen`.
2. Add the condition in `applyContentFilter` (`content_filter.go`), or a per-type group beside `applyMovieColumnFilters` (`gorm_content_repository.go`). A fact shared by several types goes through `content_facts.go`. The perspective-metrics query shares this filter. Add an index migration if the query would scan JSONB (write only; never apply).
3. Map the GraphQL input to the domain filter in `modelToContentFilter` (`resolvers/perspective_metrics_helpers.go`).

Frontend wiring for the same filters is in [Step L](#step-l-columns-and-filters).

### Step F: Resolver

In `resolvers/content_create.go`:

1. Add a `createFailure` var (`invalid`, `notFound`, `generic` client messages; clients match on them).
2. Add `createPodcast` calling the service and returning `createResult(content, err, podcastCreateFailure)`.
3. Add a `case` to `dispatchCreateContent` **and** the field to `countCreateFields`. The switch's `default` dereferences `in.Passage`, so a counted field with no case panics.

In `resolvers/helpers.go`, set the typed payload field in `domainToModel` if Step C added one.

### Step G: Wiring

In `internal/assembly/externals.go`: add the client to `Externals`, set it in `NewExternals` (real, demo fixture, and unconfigured when a key is missing), and pass it through `ContentOptions()` with a new `services.With…` option. `NewContentService` and `cmd/server/main.go` normally don't change.

## Frontend

### Step H: Registry, types and queries

1. Add `'PODCAST'` to the `ContentType` union in `queries/content/index.ts`.
2. Add `contentTypes/descriptors/podcast.ts` and register it in `registry.ts` (the `Record` forces one per type; its order is the Type filter's order). This drives the Type column glyph, labels and the add form's type select.
3. Add new fields to `ContentItem`, and the create document using `createContent(input: { podcast: … })` (model: `CREATE_CONTENT_FROM_WEBSITE`).
4. Select each new field where a column reads it: in that column's `data` fragment (`columnFragment`), or in `LIBRARY_BASE` (`utils/libraryColumns/base.ts`) only if the pinned columns or the mobile card list read it. Never hand-write a `ListContent` query; see [QUERY_BUDGET.md → Field selection](../../../.docs/QUERY_BUDGET.md#field-selection).

### Step I: Detection and validation

1. Create `utils/{type}.ts` with the input validator.
2. In `utils/detectContentType.ts`: add the `DetectionResult` variant, place the check in `detectContentCandidates` in precedence order (and update its comment), and add the source's hosts to `CLAIMED_HOSTS` so its other URLs are never taken as a webpage.

### Step J: Add Content form

Extend Add Content; do not create a new popover or header button.

- Hook: `queries/content/useAddPodcast.ts`, using the authenticated `graphqlRequest()` wrapper (model: `useAddMovie.ts`, including `quiet` and cache eviction). Surface `alreadyExisted`.
- `useAddContent.svelte.ts`: `ChosenType`; the hook, plus `isPending`, `isSuccess`, `saved`, `isSubmitDisabled`, `submit` and `reset` (the reset stays inside `untrack`, or a success is wiped before the popover closes).
- `descriptor.ts`: add the hook name to `AddFlowHook`.
- `AddContentFields.svelte`: per-type fields, errors and type-only notices (e.g. attribution).
- `AddContentPopover.svelte`: the description copy, naming only the common input forms.
- Component tests that render a host of this hook must `vi.mock` the new hook.

### Step K: Item cell, details, cards

- `libraryItemCellRenderer.ts`: a branch for the type's thumbnail or fallback.
- `ContentDetailsModal.svelte`: a type-specific layout, without YouTube-only controls. Put it in `{Type}Body.svelte` and `{Type}Tiles.svelte` (as Movie, Book and WebPage do), leaving only the branch in the modal.
- `LibraryCardList.svelte`: the facts that replace views, likes and channel.

### Step L: Columns and filters

New columns: follow [add-grid-column](../add-grid-column/SKILL.md) (each is a `LibraryColumn` in `utils/libraryColumns/`, listed in both `LIBRARY_COLUMNS` and `GRID_ORDER`). Type-specific parts:

- **Default view:** extend `ColumnView` and `columnViewFor` in `utils/grid-config.ts`, set each column's `views`, and add the header alias in `itemColumnHeader`. Default sets must fit 1212px.
- **Filter:** `filter: { key, kind, client, server }` on the column. `server` returns `ContentFilterInput` fields (declared in `filterCodec.ts`, helpers there). `client` gives the value `clientRows.ts` matches in Loaded mode, so both modes return the same rows. URL mapping, `COLUMN_LABELS` (chip text) and `COL_TO_FILTER_KEY` derive from the column.
- A derived column with no backend field gets no `filter`. Do not add a new `clientOnly` filter. The Webpage site, published and author columns still have one although `ContentFilter` already has matching fields (`webPageSiteContains`, `webPageAuthorContains`, `publishedAfter`/`publishedBefore`); they lack the frontend `server` mapping.
- **Search scopes:** if the type adds a scope, extend `searchScopesFor` in `utils/gridUrlState.ts` and `ContentSearchField` on the backend.

## Testing

### Backend

Tests are `t.Run`/table tests; name new per-type files after the Movie ones.

| File | Cover |
|------|-------|
| `backend/test/domain/content_test.go` | New constant; new domain fields and nil handling |
| `backend/test/services/content_service_{type}_test.go` | Success, duplicate URL (`ErrAlreadyExists` with the row, no fetch), invalid input, rejected content, adapter errors, save failure; mock for the new client |
| `backend/test/resolvers/content_{type}_resolver_test.go` | `createContent` with the type's field: success and `contentType`, duplicate (`alreadyExisted`), each error message; filtering by the new enum value |
| `backend/internal/adapters/repositories/postgres/{type}_filters_test.go` | Per `ContentFilter` field: match, no match, boundaries, nulls; search scopes |
| `backend/internal/adapters/repositories/postgres/computed_cursor_test.go` | Each new sort field: page 1 and page 2 differ, both directions |
| `backend/internal/adapters/repositories/postgres/query_count_test.go` | Query count if a filter or field adds a join, subquery or loader |

### Frontend

| File (under `frontend/tests/`) | Cover |
|------|-------|
| `unit/detectContentType.test.ts`, `unit/{type}.test.ts` | Detection precedence; valid, invalid and edge inputs |
| `unit/contentTypes/registry.test.ts` | Keys match the schema; addable order |
| `unit/hooks-useAdd{Type}.test.ts`, `components/AddContentPopover.test.ts` | Autodetect, manual select, submit calls the type's mutation, success closes, each error, type-only notice only for this type |
| `unit/queries-content.test.ts` | New document is a mutation with the right input and fields; new types exported |
| `unit/fieldSelection/libraryFragments.test.ts` | Coverage proxy passes; update `TODAY_ROW_FIELDS` |
| `unit/{type}Columns.test.ts`, `unit/library-columns.test.ts` | Columns, default views, width budget, renderers, formatter edge values |
| `unit/grid-config.test.ts`, `unit/gridUrlState.test.ts`, `unit/{type}Filters.test.ts` | Header alias; URL round-trip, GraphQL mapping, `filterContentRows` parity with the server, chip label (`components/FilterChips.test.ts`) |
| `unit/libraryItemCellRenderer.test.ts` | Thumbnail and fallback |
| `components/ContentDetailsModal.typeFacts.test.ts`, `components/LibraryCardList.test.ts` | The type's details and card facts, per state |

`components/ContentLibrary.test.ts` is limited by jsdom; update it if new props or state logic appear.

## Verification

1. `go build ./...` and `gofmt -l .` in `backend/`.
2. `go test ./...` in `backend/`. First run `test -n "$DATABASE_URL"`. Exit 0 means it is set, and integration tests write to whatever it names: don't run `go test ./...` unless that is a throwaway database. Otherwise leave them to CI. See [backend/CLAUDE.md](../../../backend/CLAUDE.md#testing).
3. `pnpm run test:run` in `frontend/`.
4. Manual (local, on a throwaway database; creating rows needs the owner's OK): create through Add Content, check icon and formatting in the table.
5. Sort by each new field, paging to page 2+ in both directions.
6. Every filter in both modes: All Items (server) and Loaded (client) return the same rows, the URL round-trips, the chip reads correctly, the Type filter reaches the server in Loaded mode and the footer total reflects it.
7. Mobile card list shows the type's own facts.
8. Re-walk the [per-type surface checklist](DECISIONS.md#per-type-surface-checklist): every row has an answer and a pinning test.

## Enum casing

| Layer | Format | Example |
|-------|--------|---------|
| Go domain constant | UPPER_SNAKE | `ContentTypeWebPage = "WEB_PAGE"` |
| Database storage | lower_snake | `"web_page"` |
| GraphQL schema | UPPER_SNAKE | `WEB_PAGE` |
| Frontend TypeScript | UPPER_SNAKE string | `contentType === 'WEB_PAGE'` |
| Frontend URL (`f.type=`) | lower_snake | `web_page` |

Mappers convert between Go and the database (`strings.ToLower` / `ToUpper`, `contentTypeToDBValue`).
