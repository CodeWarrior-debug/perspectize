# Wikidata-backed claim attribution and authority cache

Status: draft <!-- drafted 2027-01-01; awaiting owner sign-off on remaining open questions before implementing -->

## Problem

Claims in Perspectize are stored as rows in `public.content` with `content_type = 'claim'` (`domain.ContentTypeClaim = "CLAIM"`). Today a claim holds:
- `name`: normalized claim text (≥ 2 words, ≤ 300 characters)
- `response` (`jsonb`): `{"text", "html", "parentContentId"?}`
- `custom_fields` (`jsonb`): `effectiveDate`/`evaluateBy` (being deprecated per [2026-11-29-claim-fields-and-edit-lock-design.md](../../docs/superpowers/specs/2026-11-29-claim-fields-and-edit-lock-design.md)) plus approved `contextHtml` and `relatedContentIds`
- `primary_category_id`: optional FK to `categories` (topical Wikidata grouping)

There is **no structured original-speaker or source-actor model**. Authors, speakers, researchers, and organizations cannot be attached as normalized, disambiguated entities without either storing unlinked free-text strings (which drift and cannot be filtered or deduplicated) or attempting to bulk-import 13M+ Wikidata human and organization records locally (operationally infeasible and unnecessary).

## Proposed outcome

Introduce a **lazy-loaded local authority cache** (`attributions` / `actors` table) backed by Wikidata, reusing Perspectize's existing `categories` + `wikidata.Client` pattern:

- **Optional & governed by claim edit lock:** Claim attribution is **optional** (coexisting with the *"State the point itself, not that someone said it"* guidance in [2026-11-29-claim-fields-and-edit-lock-design.md](../../docs/superpowers/specs/2026-11-29-claim-fields-and-edit-lock-design.md)). Changing or clearing it is owner-only and locked whenever another user depends on the claim, until the challenge + improve process ([editing-judge.md](editing-judge.md)) is in place.
- Store a nullable unique `wikidata_qid` (e.g., `Q937`) via a partial unique index (`WHERE wikidata_qid IS NOT NULL`) so non-notable local sources can coexist without QID collisions.
- Support typed `entity_type` values:
  - `PERSON` (Wikidata `P31=Q5`)
  - `ORGANIZATION` (Wikidata `P31=Q43229`)
  - `UNKNOWN` (local fallback for non-notable or unverified sources not in Wikidata)
- Cache `display_name`, `aliases` (`TEXT[]`), `description`, `wikipedia_url`, `verified` status, and a nullable `metadata` (`JSONB`, no `DEFAULT`) snapshot (primary occupation/role, external authority IDs such as ORCID `P496` and VIAF `P214`) locally so UI rendering, details views, and autocomplete cache hits do not call external APIs on every read.
- During claim creation or extraction, resolve speaker/source names via the Wikidata Action API (`wbsearchentities` / `wbgetentities`) and **gracefully fall back** to creating a local unverified record (`wikidata_qid = NULL`, `verified = false`) when no confident match exists or Wikidata is unavailable.

## Affected users and systems

- **Users:** People declaring, browsing, filtering, or inspecting claims (and future content types if reused as a general actor/attribution table).
- **Database & Backend (Go / PostgreSQL / GraphQL):**
  - New provisional migration `backend/migrations/000042_add_attributions.{up,down}.sql` (written only; applied manually per environment).
  - New Go domain types, repository ports, Postgres + cached repositories, `WikidataEntityClient` port + `wbgetentities` claims parsing in `backend/internal/adapters/wikidata/`, `AttributionService`, `dataloadgen` batcher, GraphQL schema additions, and sibling resolver file.
- **Frontend (SvelteKit):**
  - Declare page (`frontend/src/routes/declare/+page.svelte`) and `ClaimForm.svelte` typeahead picker (mirroring `CategoryTypeahead.svelte`) with an explicit *"Use '<typed name>' (unverified)"* fallback.
  - Claim queries/mutations (`frontend/src/lib/queries/content/claims.ts`), details modal, and optional Claim Library column.
- **Glossary:** Update `GLOSSARY-MAP.md` (keep **attribution / actor** distinct from **source content** — the video/article/book a claim was drawn from — and from **category** — topical Wikidata grouping).

## Constraints

- **No 13M+ bulk import:** Entities are fetched on demand and cached locally when referenced.
- **No external API calls on reads:** UI rendering and cached lookups read from Postgres + in-memory TTL cache only.
- **Repository architecture rules (`backend/scripts/arch-check.sh`):**
  - **B1/B3:** Respect `.go-arch-lint.yml` hexagonal boundaries.
  - **B2:** Every new `Mutation` carries `@auth` and derives the actor via `auth.RequireAuth` / `auth.ForContext`.
  - **B4:** Every added/changed repository method ships a `querycount.Attach(t, db)` test proving batching (`= ANY(CAST(? AS bigint[]))`, `clause.Returning{}`).
  - **B6:** Every service write method takes an actor/userID parameter.
  - **B7:** No `time.Now()` in services or repositories — inject a clock (`func() time.Time`).
  - **B8:** Wrap errors with `%w`, never `%v`; use sentinel errors in `core/domain/errors.go`.
- **Database conventions:**
  - `SERIAL` / `BIGSERIAL` integer PKs (no UUIDs anywhere in the repo).
  - Optional `JSONB` columns (`metadata`) MUST be **nullable with NO `DEFAULT`** (`NULL` = unset).
  - Stored enums: UPPERCASE Go constants mapped to lowercase Postgres `text CHECK (...)`.
  - **Never** run `make migrate-up` / `migrate-down` locally against `DATABASE_URL` (shared Neon DB).
- **File-size ratchet (`backend/.size-ceilings.txt`):** The following grandfathered files are **off-limits to grow** and all new logic must live in sibling files:
  - `internal/core/services/content_service.go` (1245 lines)
  - `internal/adapters/repositories/postgres/gorm_content_repository.go` (659 lines)
  - `internal/adapters/repositories/postgres/gorm_mappers.go` (655 lines)
  - `internal/adapters/graphql/resolvers/content.resolvers.go` (837 lines)
  - `internal/adapters/graphql/resolvers/helpers.go` (1278 lines)
- **Subject to claim edit lock:** Changing or clearing a claim's attribution is owner-only and blocked under the claim edit lock (whenever another user depends on the claim via perspectives, todos, child content, or related items), until the challenge + improve process ([editing-judge.md](editing-judge.md)) is in place.
- **Rollout:** Dark-backend rollout (backend schema/API first, unused by live frontend until the frontend PR ships).

## Open questions

> *Note: Recommended defaults below are **unconfirmed** proposals — recorded strictly to capture intent and a possible approach for later review. Nothing is scheduled for implementation.*

1. **Table naming & linking cardinality:**
   - Name the table `attributions` or `actors`?
   - Single nullable FK `content.attribution_id` (mirrors `content.primary_category_id`, simplest) **vs.** normalized `content_attributions` join table (supports multiple speakers/co-authors, role labels like `speaker`/`author`/`cited_org`, ordering, and cleaner reuse across future content types)?
   - **Recommended default:** Name the cache table `actors` (clearer domain noun, reusable beyond claims) paired with a normalized `content_attributions` join table (`content_id ON DELETE CASCADE`, `actor_id ON DELETE RESTRICT`, `role`, `display_order`) even if the v1 Declare UI exposes a single picker — avoids a breaking migration when multi-speaker claims or roles arrive.
2. **Unverified local record lifecycle:**
   - Are unverified local records (`wikidata_qid IS NULL`) per-user or shared & deduplicated by normalized name (risk of typos/collisions across users)?
   - If unverified rows carry `created_by_user_id`, deletion uses `ON DELETE RESTRICT` + `ReassignByUser` in `UserService.Delete`.
   - Should there be a flow to later promote/merge an unverified row into a verified Wikidata QID row?
   - **Recommended default:** Scope unverified rows (`wikidata_qid IS NULL`) to `created_by_user_id` (not globally deduped across users) to prevent cross-user label conflicts and typo-squatting, with `ON DELETE RESTRICT` + `ReassignByUser` in `UserService.Delete`, plus a future promote-to-QID merge path.
3. **Resolution trigger & confidence threshold:**
   - Primary UX: explicit user-selected typeahead on Declare (mirroring `CategoryTypeahead.svelte`) with manual "use unverified name" fallback **vs.** automatic best-effort resolution during claim extraction/import (and what confidence rule qualifies as an auto-match without misattributing homonyms like "John Smith")?
   - **Recommended default:** Explicit user-selected typeahead on Declare (mirroring `CategoryTypeahead.svelte`) with manual *"Use '<typed name>' (unverified)"* fallback as the primary UX to avoid silent homonym misattribution; reserve automatic best-effort resolution for future batch extraction/import with strict unambiguous matching.
4. **Metadata snapshot staleness:**
   - Treat `metadata` (`description`, occupation/role, ORCID/VIAF, `enwiki` URL) as an immutable snapshot at insert time, lazily refreshed on read/write after a TTL (e.g. 30–90 days), or manually refreshed?
   - **Recommended default:** Snapshot-at-insert with lazy refresh on write when `fetchedAt` > 90 days (keeps reads 100% local and fast).

## Downstream

- Spec: [../../docs/superpowers/specs/2027-01-01-claim-wikidata-attribution-design.md](../../docs/superpowers/specs/2027-01-01-claim-wikidata-attribution-design.md)
- Related specs:
  - [../../docs/superpowers/specs/2026-10-23-claim-content-type-design.md](../../docs/superpowers/specs/2026-10-23-claim-content-type-design.md)
  - [../../docs/superpowers/specs/2026-11-29-claim-fields-and-edit-lock-design.md](../../docs/superpowers/specs/2026-11-29-claim-fields-and-edit-lock-design.md)
- Plan(s): _not yet written (pending intent sign-off and superpowers planning pass)_
- PRs:
  - [ ] _none yet_
