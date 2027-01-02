# Claim Attribution & Authority Cache (Wikidata-Backed)

> ⚠️ Written without superpowers loaded — a superpowers-enabled session should review via `writing-plans` before this is executed.

**Intent:** [claim-wikidata-attribution.md](../../../project-management/intents/claim-wikidata-attribution.md)  
**Status:** Draft (edit-lock & optionality settled — awaiting owner confirmation on Open Questions 1–4 in the intent; unconfirmed recommended defaults are recorded there)

## 1. Current Baseline (Key Findings)

- **Claims live in `public.content`** (`content_type = 'claim'`, latest migration: `000041_drop_perspective_review_status`). Next free provisional migration number: **`000042`**.
- **Existing authority-cache precedent:** `categories` (`000015_add_categories.up.sql` + `000027_add_category_wikipedia_url.up.sql`) already provides a lazy-loaded Wikidata cache with:
  - `backend/internal/adapters/wikidata/client.go` (10s timeout, `otelhttp.NewTransport`, Wikimedia `User-Agent`, 2 linear retries on `429`/`5xx`).
  - `backend/internal/adapters/repositories/cached/category_repository.go` (5m TTL, injected clock, generation counter, write-through refresh on `Upsert`).
  - `backend/internal/core/services/category_service.go` (graceful degradation on Wikidata error).
  - `frontend/src/lib/components/CategoryTypeahead.svelte` (300ms debounce, min 2 chars).
- **Important gaps in `wikidata.Client` vs newer adapters (`tmdb`, `openlibrary`):**
  - Port `backend/internal/core/ports/services/wikidata_client.go:9-11` explicitly restricts calls to `wbsearchentities` and `wbgetentities (sitelinks only)`.
  - No `io.LimitReader` response-size cap.
  - No URL-safe error sanitization (`*url.Error` can embed full query URLs).
  - No in-memory TTL response cache or `pkg/limiter` concurrency cap.

## 2. Draft Database Migration Sketch (NOT APPLIED)

Provisional files: `backend/migrations/000042_add_attributions.{up,down}.sql`

```sql
-- 000042_add_attributions.up.sql (PROVISIONAL — DO NOT APPLY LOCALLY)
CREATE TABLE IF NOT EXISTS public.attributions (
    id                 SERIAL PRIMARY KEY,
    wikidata_qid       TEXT NULL,
    entity_type        TEXT NOT NULL DEFAULT 'unknown'
                       CHECK (entity_type IN ('person', 'organization', 'unknown')),
    display_name       TEXT NOT NULL,
    aliases            TEXT[] NULL,
    description        TEXT NOT NULL DEFAULT '',
    wikipedia_url      TEXT NOT NULL DEFAULT '',
    verified           BOOLEAN NOT NULL DEFAULT false,
    metadata           JSONB NULL, -- nullable, NO DEFAULT (NULL = unset)
    created_by_user_id INTEGER NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Partial unique index: enforces uniqueness for Wikidata-backed rows while allowing
-- multiple local unverified rows with wikidata_qid IS NULL.
CREATE UNIQUE INDEX IF NOT EXISTS idx_attributions_wikidata_qid
    ON public.attributions (wikidata_qid)
    WHERE wikidata_qid IS NOT NULL;

-- Case-insensitive lookup index for local autocomplete/dedupe.
CREATE INDEX IF NOT EXISTS idx_attributions_display_name_lower
    ON public.attributions (LOWER(display_name));

-- Option A (Single FK, mirrors content.primary_category_id):
ALTER TABLE public.content
    ADD COLUMN IF NOT EXISTS attribution_id INTEGER NULL
        REFERENCES public.attributions(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_content_attribution_id
    ON public.content (attribution_id)
    WHERE attribution_id IS NOT NULL;
```

**Option A vs Option B comparison (Open Question 1):**

| Approach | Pros | Cons |
|---|---|---|
| **Option A: `content.attribution_id` FK** | Exact mirror of `primary_category_id`; trivial `AttributionByID` dataloader (+1 query); no join table overhead. | Max 1 attribution per claim; cannot attach a role (e.g. `speaker` vs `quoted_org`). |
| **Option B: `content_attributions` join table** | Supports multiple speakers/co-authors, `role`, and `display_order`; cleaner future reuse across books/articles/videos. | Extra join table (`content_id ON DELETE CASCADE`, `attribution_id ON DELETE RESTRICT`) and batch loader returning `[]Attribution`. |

*(If `created_by_user_id` is kept on unverified rows, `UserService.Delete` must call `ReassignByUser` before deleting a user.)*

**Proposed `metadata` JSONB snapshot shape (when non-null):**

```json
{
  "schemaVersion": 1,
  "primaryOccupation": "theoretical physicist",
  "occupationQids": ["Q169470"],
  "externalIds": {
    "orcid": "0000-0000-0000-0000",
    "viaf": "75121530"
  },
  "fetchedAt": "2027-01-01T00:00:00Z"
}
```

## 3. Resolution & Fallback Flow

```mermaid
flowchart TD
    A["Claim creation / extraction\n(speaker name or selected QID)"] --> B{"QID provided?"}
    B -- Yes --> C["Check local DB cache\nGetByWikidataQID(qid)"]
    C -- Hit --> D["Link content to cached\nattribution ID (0 API calls)"]
    C -- Miss --> E["Wikidata wbgetentities\nprops=labels|descriptions|aliases|claims|sitelinks"]
    B -- No --> F["Search local cache + optionally\nwbsearchentities (type=item)"]
    F --> G{"Confident match?\n(user pick or exact single match)"}
    G -- Yes --> C
    G -- No --> H["Graceful Fallback:\nCreateLocal(wikidata_qid=NULL,\nentity_type='unknown', verified=false)"]
    E -- Success --> I["Map P31: Q5→PERSON, Q43229→ORGANIZATION,\nelse UNKNOWN; extract P496/P214/P106/enwiki"]
    I --> J["Upsert ON CONFLICT (wikidata_qid)\nDO UPDATE ... RETURNING *"]
    J --> D
    E -- "Error / Timeout / 429" --> K["Log slog.WarnContext;\ncreate local unverified fallback"]
    K --> H
    H --> D
```

**Mapping rules from Wikidata `wbgetentities`:**
- **Entity type (`P31` instance of):**
  - Contains `Q5` (human) → `PERSON`
  - Contains `Q43229` (organization) → `ORGANIZATION`
  - Otherwise → `UNKNOWN`
- **Rank selection:** Prefer `preferred` over `normal`; ignore `deprecated` statements.
- **Fields extracted:** `labels.en.value` → `display_name`, `descriptions.en.value` → `description`, `aliases.en[].value` → `aliases`, `sitelinks.enwiki.title` → `wikipedia_url`, `claims.P106` (occupation QIDs), `claims.P496` (ORCID), `claims.P214` (VIAF).
- **Zero-blocking guarantee:** Any Wikidata outage, timeout, 429, or missing match degrades gracefully to a local unverified record (`verified = false`, `wikidata_qid = NULL`) so claim creation never fails due to an external API hiccup.

## 4. Go Hexagonal Architecture Fit & Blast-Radius Minimization

1. **New sibling `WikidataEntityClient` port** (`internal/core/ports/services/wikidata_entity_client.go`):
   - Do **not** add methods to existing `WikidataClient` (`wikidata_client.go`), which would break ~20 existing `mockWikidataClient` test mocks.
   - `*wikidata.Client` satisfies both interfaces structurally.
2. **Optional `Resolver.AttributionService` field** (`internal/adapters/graphql/resolvers/resolver.go`):
   - Attach post-`NewResolver` (matching `ImportService`, `SourceData`, `PerspectiveMetricsService` at lines `26-32`). Avoids breaking `NewResolver(...)` call signatures across ~30 test files and `internal/perf/`.
3. **Cached Repository wrapper** (`internal/adapters/repositories/cached/attribution_repository.go`):
   - Mirrors `cached/category_repository.go`: ID-keyed 5m TTL map, injected clock (`func() time.Time`), generation counter to prevent stale read-fill races, max-entry eviction, and write-through refresh on `UpsertByWikidataQID` / `CreateLocal`.
4. **Dataloader** (`internal/adapters/graphql/dataloader/dataloader.go`):
   - Add `AttributionByID *dataloadgen.Loader[int, *domain.Attribution]` backed by `= ANY(CAST(? AS bigint[]))` batched SQL so listing N claims with attributions takes exactly **+1 DB query** (0 when `attribution` is not selected).
5. **`.go-arch-lint.yml`:**
   - Update `wikidata` component `mayDependOn` from `[domain]` to `[domain, ports, pkg]` only if `internal/adapters/wikidata` imports `pkg/limiter`.
6. **Claim edit-lock enforcement (unlike `SetPrimaryCategory`):**
   - Setting or clearing attribution on a claim is **owner-only** and MUST execute inside one transaction: `SELECT ... FOR UPDATE` on the claim row, check all 4 dependency kinds (perspectives, todos, child content, and related links owned by someone other than the claim's owner), and either update or return `domain.ErrClaimHasOthers` — matching `2026-11-29-claim-fields-and-edit-lock-design.md`. This stays in effect until the challenge + improve process ([editing-judge.md](../../../project-management/intents/editing-judge.md)) ships.
7. **File-size ratchet compliance (`.size-ceilings.txt`):**
   - Put all new logic in sibling files (`gorm_attribution_mappers.go`, `gorm_attribution_repository.go`, `gorm_content_attribution.go`, `attribution_service.go`, `attribution.resolvers.go`, `entities.go`).
   - Only make minimal struct-field / wiring additions to `domain/content.go`, `gorm_models.go`, `assembly/externals.go`, `server/api.go`, `dataloader.go`, and `resolver.go`.

## 5. Shared Wikidata Client Synergy

Both this design and the companion **Software Wikidata Entity-Resolution Bridge** ([2027-01-01-software-wikidata-resolution-bridge-design.md](2027-01-01-software-wikidata-resolution-bridge-design.md)) extend `backend/internal/adapters/wikidata/` with the exact same foundational upgrade:
- Generic `wbgetentities` call fetching `props=labels|descriptions|aliases|claims|sitelinks` (batchable up to 50 QIDs per request)
- Shared claim-rank selection helper (`preferred` > `normal`, skip `deprecated`)
- `io.LimitReader` response-size cap (5 MiB, matching `tmdb`/`openlibrary`)
- URL-safe error sanitization (never leak raw `*url.Error` strings)
- Optional `pkg/limiter` outbound concurrency cap + measured defaults in `.docs/CAPACITY_REGISTER.md`

Building that hardened `internal/adapters/wikidata/entities.go` layer **once** serves both features cleanly.

## 6. Complete File Impact Map

### Backend
| Layer | Path | Action & Notes |
|---|---|---|
| Migration | `backend/migrations/000042_add_attributions.{up,down}.sql` *(provisional)* | **New.** Table, partial unique index on `wikidata_qid`, lowercase `CHECK`, `TEXT[]` aliases, nullable `metadata JSONB` (no default), FK (or join table). Write-only; never apply locally. |
| Domain | `backend/internal/core/domain/attribution.go` | **New.** `Attribution`, `AttributionEntityType` (`PERSON`, `ORGANIZATION`, `UNKNOWN`), `AttributionMetadata`, `WikidataEntityDetails`. |
| Domain | `backend/internal/core/domain/content.go` | **Modify** (`Content` struct, lines `158-183`): add `AttributionID *int` (Option A). |
| Domain | `backend/internal/core/domain/errors.go` | **Modify.** Add attribution sentinels if needed. |
| Port (Repo) | `backend/internal/core/ports/repositories/attribution_repository.go` | **New.** `UpsertByWikidataQID`, `CreateLocal`, `GetByID`, `GetByIDs`, `GetByWikidataQID`, `SearchLocal`. |
| Port (Repo) | `backend/internal/core/ports/repositories/content_repository.go` | **Modify.** Add `UpdateAttributionID`. |
| Port (Svc) | `backend/internal/core/ports/services/wikidata_entity_client.go` | **New.** Separate port to avoid breaking existing `mockWikidataClient` mocks. |
| Port (Svc) | `backend/internal/core/ports/services/attribution_service.go` | **New.** `SearchAuthorities`, `SetContentAttribution`, `RemoveContentAttribution`, `GetByID`, `GetByIDs`. |
| Adapter | `backend/internal/adapters/wikidata/entities.go` | **New sibling.** `GetEntity(ctx, qid)` via `wbgetentities` (`labels\|descriptions\|aliases\|claims\|sitelinks`), `io.LimitReader`, URL-safe errors, optional `pkg/limiter`. |
| Arch Lint | `backend/.go-arch-lint.yml` | **Modify** (only if `wikidata` imports `ports`/`pkg`). |
| Repo (PG) | `backend/internal/adapters/repositories/postgres/gorm_models.go` | **Modify** (290 lines): add `AttributionModel`, `ContentModel.AttributionID`. |
| Repo (PG) | `backend/internal/adapters/repositories/postgres/gorm_attribution_mappers.go` | **New sibling.** Avoids growing `gorm_mappers.go` (ceiling 655). |
| Repo (PG) | `backend/internal/adapters/repositories/postgres/gorm_attribution_repository.go` | **New.** `clause.OnConflict`, `clause.Returning{}`, `= ANY(CAST(? AS bigint[]))`, injected clock. |
| Repo (PG) | `backend/internal/adapters/repositories/postgres/gorm_content_attribution.go` | **New sibling.** Avoids growing `gorm_content_repository.go` (ceiling 659). Transactional owner check + `SELECT ... FOR UPDATE` edit-lock check (4 dependency kinds, returning `domain.ErrClaimHasOthers`) before updating `attribution_id`. |
| Repo (Cache) | `backend/internal/adapters/repositories/cached/attribution_repository.go` | **New.** Mirrors `cached/category_repository.go`. |
| Service | `backend/internal/core/services/attribution_service.go` | **New.** Cache-first QID resolution, graceful unverified fallback, owner-only + claim edit-lock enforcement (`domain.ErrClaimHasOthers` when locked, until `editing-judge` ships), injected clock (B7), actor param on writes (B6). |
| Assembly | `backend/internal/assembly/externals.go` | **Modify** (170 lines): wire entity client (+ demo fixture handling). Update `externals_test.go`. |
| Server | `backend/internal/server/api.go` | **Modify** (252 lines): add `AttributionService` to `Deps`, attach to `resolver`, pass into `graphqldl.Services`. |
| Main | `backend/cmd/server/main.go` | **Modify** (480 lines — watch 500-line cap; extract helper if needed). |
| Schema | `backend/schema.graphql` | **Modify.** `enum AttributionEntityType`, `type Attribution`, `Content.attribution`, `SetContentAttributionInput`, `@auth` mutations. |
| Codegen | `backend/gqlgen.yml` | **Modify.** Bind `AttributionEntityType` to domain enum; `Content.attribution: { resolver: true }`, `extraFields: AttributionID`. |
| Dataloader | `backend/internal/adapters/graphql/dataloader/dataloader.go` | **Modify** (317 lines): add `AttributionByID` loader + `attributionBatcher`. |
| Resolver | `backend/internal/adapters/graphql/resolvers/resolver.go` | **Modify** (79 lines): optional `AttributionService` field. |
| Resolver | `backend/internal/adapters/graphql/resolvers/attribution.resolvers.go` | **New sibling.** Avoids growing `content.resolvers.go` (837) and `helpers.go` (1278). |

### Tests & Verification
- `backend/internal/adapters/wikidata/entities_test.go` — `httptest.Server` tests for `wbgetentities`, P31 mapping, external IDs, rank selection, retries, error sanitization.
- `backend/internal/adapters/repositories/postgres/gorm_attribution_repository_test.go` — `sqlmock` + `querycount.Attach(t, db)` (mandatory for B4).
- `backend/internal/adapters/repositories/cached/attribution_repository_test.go` — TTL, generation counter, write-through.
- `backend/internal/core/services/attribution_service_test.go` — cache hit (0 API calls), miss + upsert, Wikidata outage → fallback, owner-only enforcement, and edit-lock rejection (`domain.ErrClaimHasOthers` for each of the 4 dependency kinds, lifted when removed).
- `backend/internal/adapters/graphql/dataloader/dataloader_test.go` — N loads → 1 `GetByIDs` call.
- `backend/test/roundtrips/` — end-to-end statement count pinning (`harness_test.go`).
- `go vet -tags perf ./internal/perf/...` and `backend/scripts/arch-check.sh`.

### Frontend Touchpoints (Follow-up PR)
- `frontend/src/lib/queries/content/claims.ts` & `frontend/src/lib/queries/content/index.ts` — add `attribution` field selection + search/set/remove mutation hooks.
- `frontend/src/lib/components/declare/ClaimForm.svelte` & `frontend/src/routes/declare/+page.svelte` — typeahead picker (mirroring `CategoryTypeahead.svelte`) with unverified fallback action.
- `frontend/src/lib/components/ContentDetailsModal.svelte` (sibling component if needed) & Claim Library column config (`frontend/src/lib/utils/grid-config.ts`, `libraryColumns/`).
