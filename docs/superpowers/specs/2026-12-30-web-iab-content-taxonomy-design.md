# Website & Webpage Classification via IAB Content Taxonomy 3.2 — Design

> ⚠️ Written without superpowers loaded — a superpowers-enabled session should review via `writing-plans` before this is executed.

**Status:** proposal, not reviewed (2026-12-30). **Do not implement yet** — this spec enriches the Website/Webpage direction with long-term taxonomy persistence, display, and default column architecture.

**Intent:** [project-management/intents/web-iab-content-taxonomy.md](../../../project-management/intents/web-iab-content-taxonomy.md)
**Extends:** [webpage content type design](2026-11-11-web-page-content-type-design.md) and [webpage roles, websites and blog import design](2026-11-12-web-page-website-and-blog-import-design.md)
**Upstream standard:** [IAB Tech Lab `Content Taxonomy 3.2.tsv`](https://github.com/InteractiveAdvertisingBureau/Taxonomies/blob/develop/Content%20Taxonomies/Content%20Taxonomy%203.2.tsv) (`InteractiveAdvertisingBureau/Taxonomies`)

---

## 1. Which IAB Taxonomy Applies (Content vs Audience vs Ad Product vs Podcast)

The `InteractiveAdvertisingBureau/Taxonomies` repository publishes multiple taxonomies for different parts of the ad-tech ecosystem. Only **Content Taxonomy** fits Perspectize's content library:

| IAB Taxonomy / Folder | What it classifies | Fit for Perspectize `WEBSITE` & `WEB_PAGE`? | Recommendation |
|---|---|---|---|
| **`Content Taxonomies/`** (`Content Taxonomy 3.2.tsv` + 3.x Descriptive Vectors) | **What content is about** (751 hierarchical Tier 1–4 topic nodes in v3.2) and **how/where it is presented** (orthogonal Descriptive Vectors: Environment/Channel, Type/Purpose, Media Format, Source, Language). | **Direct fit.** Covers both topical verticals (*Technology & Computing → Artificial Intelligence*) and structural site/page archetypes (*Forum/Community*, *Marketplace/eCommerce*, *Utility/Online Tool*, *Review*, *Academic/Research*). | **Adopt as the primary standard.** |
| **`Audience Taxonomies/`** (`Audience Taxonomy 1.1.tsv`) | **Who the user/viewer is** (demographics, interests, purchase intent for DMPs and ad targeting). | **Poor fit.** Perspectize classifies *content items*, not user tracking cohorts. | **Do not adopt.** (If a future feature ever adds "intended audience" as an editorial tag, model it separately.) |
| **`Ad Product Taxonomies/`** (`Ad Product Taxonomy 2.0`) | **What product or service an ad creative is selling** (used by publishers for ad-category blocking). | **Not applicable.** Perspectize does not traffic or classify ad creatives. | **Do not adopt.** |
| **Podcast (`implementation.md` inside `Content Taxonomies/`)** | Not a separate topic taxonomy: IAB v3.x classifies podcasts by combining the standard **Content Taxonomy Aboutness** tree with the **Audio / Podcast** Form Factor vector. | **Future reuse bonus.** | **No separate podcast taxonomy needed.** Using Content Taxonomy 3.x tables now means a future `PODCAST_SHOW` / `PODCAST_EPISODE` content type plugs straight into the same persistence layer. |

### Why Content Taxonomy 3.2 specifically

- **Backward-compatible IDs:** Version 3.2 expands v3.1 from **704 to 751 categories** (adding 47 subcategories under Automotive, Crime, Disasters, Books & Literature, Business & Finance, Attractions, etc.) without deleting or reparenting any existing ID. Only one label changed (ID `381`: *"Disasters"* → *"Accidents, Tragedies, and Disasters"*).
- **Exact TSV schema:**
  ```text
  Unique ID	Parent	Name	Tier 1	Tier 2	Tier 3	Tier 4	Extension
  ```
- **LLM-ready descriptions:** Version 3.2 ships alongside standardized category guidelines and descriptions (*"what to tag"* / *"what not to tag"*). Storing those descriptions gives users hover explanations in the picker today and gives a future **Jeeves** auto-classifier authoritative prompts tomorrow.
- **Draft caveat:** As of late 2026, `Content Taxonomy 3.2.tsv` lives on the `develop` branch (public comment draft). Pinning the vendored file to a recorded commit SHA and tracking `introduced_version` lets Perspectize ingest the ratified 3.2 release (and later 3.x/4.x releases) as a clean, non-breaking metadata sync (see §4.4).

---

## 2. Clean Separation from Existing Perspectize Fields

Perspectize already has three classification-adjacent mechanisms on webpages/content. They serve distinct jobs and **must not be merged or overloaded**:

| Existing / New Concept | Scope | Backing Vocabulary | Role in Perspectize |
|---|---|---|---|
| **Wikidata Category** (`content.primary_category_id` → `categories`) | All content types | Open-ended Wikidata QIDs (millions of entities: people, historical events, specific concepts like *SvelteKit* or *Stoicism*) | Encyclopedic subject entity ("what specific thing/entity is this about?"). **Stays unchanged.** |
| **IAB Content Taxonomy** *(new)* | `WEBSITE`, `WEB_PAGE` (and extensible to any future type) | Controlled, finite IAB v3.2 tree (751 Aboutness nodes + Descriptive Vectors) | Standardized, comparable vertical/subtopic and structural classification across sites and pages — powers consistent columns, filtering, and rollups. |
| **Webpage Roles** (`response.webPageRoles`) | `WEB_PAGE` only | Small Perspectize enum (`BLOG_POST`, `SESSION_TRANSCRIPT`) mapped to Schema.org | Perspectize-specific workflow roles (e.g. blog imports, shared AI session transcripts) that IAB doesn't have exact equivalents for. **Keep in v1; revisit overlap in D3.** |
| **Imported Author Labels** (`response.labels`) | `WEB_PAGE` only | Free text from an import file's own author (e.g. a blog's custom index) | Preserves the original author's taxonomy verbatim. **Stays unchanged.** |

---

## 3. IAB Axes Mapped to `WEBSITE` vs `WEB_PAGE`

Content Taxonomy 3.x separates **Aboutness** (what it's about) from **Descriptive Vectors** (environment, source, format, purpose/type). Not every axis carries equal weight on a whole site vs a single page:

| Axis key (`axis`) | IAB Source | Example Values | Cardinality per item | Primary home |
|---|---|---|---|---|
| `aboutness` | `Content Taxonomy 3.2.tsv` (Tiers 1–4, 751 nodes) | *Technology & Computing › Artificial Intelligence*; *News and Politics › International News* | 0..3 ordered (`rank 0` = primary; `1..2` = secondary) | Both `WEBSITE` (site vertical) and `WEB_PAGE` (specific page topic) |
| `environment` | IAB 3.x Content Environment / Channel vector | *Editorial/Professional*, *Forum/Community*, *Social*, *Marketplace/eCommerce*, *Utility/Online Tool*, *Email* | 0..2 ordered (`rank 0` = primary) | Primarily **`WEBSITE`** (describes what kind of site it is); optional on `WEB_PAGE` |
| `source` | IAB 3.x Content Source vector | *Professionally Produced*, *User Generated*, *Aggregated/Curated* | 0..1 | Primarily **`WEBSITE`**; optional override on `WEB_PAGE` |
| `purpose` | IAB 3.x Content Type / Purpose vector | *News*, *Review*, *Academic/Research*, *Entertainment*, *Opinion*, *Informational* | 0..2 ordered | Primarily **`WEB_PAGE`** (what this page is doing); optional on `WEBSITE` |
| `format` | IAB 3.x Content Media Format / Form Factor vector | *Textual*, *Video*, *Audio*, *Images/Galleries*, *Mixed*, *Interactive* | 0..2 ordered | Both `WEBSITE` and `WEB_PAGE` |

> **Language vector:** IAB 3.x also defines a Content Language vector, but `WEB_PAGE` and `WEBSITE` already capture `<html lang>` in `response.lang`. Reuse `response.lang` rather than duplicating language in a second taxonomy axis.

---

## 4. Long-Term Persistence & Upgrade Architecture

### 4.1 Core rule: store stable IAB IDs, never display strings

Labels can be renamed (e.g., ID `381` in v3.2). Perspectize stores **IAB Unique IDs** as foreign keys into a local reference table. Display names and `Tier 1..4` breadcrumbs always resolve from the reference table, so upgrading the taxonomy updates every row's display automatically without rewriting historical content records.

### 4.2 Reference table: `iab_taxonomy_nodes`

One uniform table holds both the Aboutness hierarchy and the Descriptive Vectors, distinguished by `axis` and prefixed or namespaced IDs if vector IDs ever collide with Aboutness numeric IDs.

```sql
CREATE TABLE IF NOT EXISTS iab_taxonomy_nodes (
    -- Stable key: e.g. 'aboutness:381' or raw IAB Unique ID if globally unique across vendored TSVs.
    -- Using TEXT (not INTEGER) accommodates both numeric Aboutness IDs ('1'..'751')
    -- and alphanumeric/prefixed vector IDs without future schema churn.
    id                    TEXT PRIMARY KEY,
    iab_unique_id         TEXT NOT NULL,                 -- exact 'Unique ID' column from the IAB TSV
    axis                  TEXT NOT NULL CHECK (axis IN ('aboutness', 'environment', 'source', 'purpose', 'format')),
    parent_id             TEXT NULL REFERENCES iab_taxonomy_nodes(id) ON DELETE RESTRICT,
    name                  TEXT NOT NULL,                 -- exact 'Name' column (current display label)
    -- Denormalized path from TSV so Tier 1 / Tier 2 columns and tree-aware filters need NO recursive CTEs:
    tier1                 TEXT NOT NULL,
    tier2                 TEXT NULL,
    tier3                 TEXT NULL,
    tier4                 TEXT NULL,
    tier1_id              TEXT NOT NULL,                 -- root ancestor ID for O(1) Tier 1 filtering
    tier2_id              TEXT NULL,
    depth                 SMALLINT NOT NULL CHECK (depth BETWEEN 1 AND 4),
    extension             TEXT NULL,                     -- TSV 'Extension' column (e.g. sensitive/brand-safety flags)
    description           TEXT NULL,                     -- v3.2 Guidelines & Descriptions (tooltips + future LLM prompts)
    taxonomy_version      TEXT NOT NULL,                 -- e.g. '3.2-draft' or '3.2'
    deprecated_in_version TEXT NULL,                     -- set when a future IAB release retires this ID; never hard-deleted
    replaced_by_id        TEXT NULL REFERENCES iab_taxonomy_nodes(id) ON DELETE RESTRICT,
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (axis, iab_unique_id)
);

CREATE INDEX IF NOT EXISTS idx_iab_taxonomy_nodes_axis_parent
    ON iab_taxonomy_nodes (axis, parent_id);
CREATE INDEX IF NOT EXISTS idx_iab_taxonomy_nodes_axis_tier1
    ON iab_taxonomy_nodes (axis, tier1_id);
```

**Why denormalize `tier1..tier4` and `tier1_id`/`tier2_id` on the reference table?**
- The table is tiny (~751 Aboutness rows + ~40–60 Vector rows = <900 rows total, fits permanently in Postgres shared buffers and can even be cached in Go memory with version invalidation).
- Reading a row's Tier 1, Tier 2, or full `Tier 1 › Tier 2 › Tier 3 › Tier 4` breadcrumb is a single flat lookup — zero recursive CTEs.
- Filtering by a parent category (e.g. `iabAboutnessID = '596'` *Technology & Computing*) matches every Tier 2/3/4 descendant via a simple predicate (`n.id = $1 OR n.tier1_id = $1 OR n.tier2_id = $1 OR n.parent_id = $1`).

### 4.3 Assignment table: `content_iab_classifications`

```sql
CREATE TABLE IF NOT EXISTS content_iab_classifications (
    content_id          INTEGER     NOT NULL REFERENCES content(id) ON DELETE CASCADE,
    taxonomy_node_id    TEXT        NOT NULL REFERENCES iab_taxonomy_nodes(id) ON DELETE RESTRICT,
    axis                TEXT        NOT NULL CHECK (axis IN ('aboutness', 'environment', 'source', 'purpose', 'format')),
    rank                SMALLINT    NOT NULL DEFAULT 0 CHECK (rank >= 0), -- 0 = primary on this axis
    provenance          TEXT        NOT NULL CHECK (provenance IN ('USER', 'IMPORT', 'INHERITED', 'AI_SUGGESTED')),
    confidence          REAL        NULL CHECK (confidence IS NULL OR (confidence >= 0.0 AND confidence <= 1.0)),
    assigned_by_user_id INTEGER     NULL REFERENCES users(id) ON DELETE SET NULL,
    assigned_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (content_id, taxonomy_node_id),
    UNIQUE (content_id, axis, rank)
);

CREATE INDEX IF NOT EXISTS idx_content_iab_node
    ON content_iab_classifications (taxonomy_node_id, content_id);
CREATE INDEX IF NOT EXISTS idx_content_iab_content_axis
    ON content_iab_classifications (content_id, axis, rank);
```

**Why a normalized join table instead of storing IDs inside `content.response` JSONB?**

| Criterion | Normalized `content_iab_classifications` (Recommended) | `content.response.iab` JSONB only |
|---|---|---|
| Referential integrity | Enforced by Postgres `FK` (`ON DELETE RESTRICT` on nodes) | None; typos or invalid IDs silently persist |
| Hierarchical filtering (Tier 1 matches Tier 2–4) | Clean indexed `EXISTS` join against `iab_taxonomy_nodes` | Requires resolving descendant IDs in Go and building large JSONB `@>` OR lists |
| Taxonomy upgrades (label renames / remaps) | Update `iab_taxonomy_nodes` once; zero content-row rewrites | Either stale cached labels or bulk JSONB backfill |
| Multi-type reuse (`WEBSITE`, `WEB_PAGE`, future `PODCAST`) | Works for every `content` row identically | Duplicates JSONB shape per content type |
| Provenance & AI suggestions (future Jeeves) | First-class `provenance` + `confidence` columns; easy to filter verified vs suggested | Ad-hoc nested JSON objects |
| Query budget on Library list | **+1 batched dataloader query** (and **0 queries** when no IAB column is selected via `LibCol_*` fragments) | 0 extra joins, but bloats `content.response` on every read |

> **Migration hygiene (per `backend/CLAUDE.md`):** Never run `make migrate-up` / `migrate-down` during development against the shared Neon `DATABASE_URL`. Both tables ship in a dark-backend migration PR, verified against the isolated demo DB, and applied manually per environment following `.docs/MIGRATION_ROLLOUT.md`.

### 4.4 Vendoring, seeding, and long-term version upgrades

1. **Vendor the pinned TSVs in the repo:**
   - Store the exact upstream files under `backend/internal/adapters/taxonomy/data/`:
     - `Content Taxonomy 3.2.tsv`
     - `Content Taxonomy 3.x Descriptive Vectors.tsv` (once exact upstream vector file/commit is verified)
     - `VERSION.json` recording upstream repo URL, branch/tag, exact commit SHA, download date, and license notice.
   - Zero network calls at runtime or in CI tests.
2. **Idempotent sync / seed:**
   - A small idempotent Go loader (invoked by a CLI/admin sync command or versioned data migration) parses the TSVs and upserts into `iab_taxonomy_nodes`.
   - **Upgrade lifecycle (e.g., `3.2-draft` → `3.2` final → `3.3` → `4.0`):**
     - New IDs → `INSERT`.
     - Renamed labels or updated descriptions → `UPDATE name, tier1..tier4, description, taxonomy_version`.
     - Retired IDs → **never `DELETE`**; set `deprecated_in_version` and (using IAB's official `Taxonomy Mappings/` crosswalks) `replaced_by_id`.
     - Deprecated nodes stay hidden in pickers for new assignments, continue rendering cleanly on historical content rows (optionally showing a subtle "Mapped to …" hint or migrating via an explicit admin command).
3. **User deletion hook:**
   - `assigned_by_user_id` uses `ON DELETE SET NULL`, so user deletion never breaks content classifications.

---

## 5. Display, GraphQL Contract, and Default Columns

### 5.1 GraphQL shape (column-driven field selection)

Consistent with [column-driven field selection](2026-12-05-column-driven-field-selection-design.md), IAB fields live on a dedicated resolver field backed by a per-request dataloader so views that don't display IAB columns pay **zero SQL queries and zero payload bytes**:

```graphql
enum IabTaxonomyAxis {
  ABOUTNESS
  ENVIRONMENT
  SOURCE
  PURPOSE
  FORMAT
}

enum ClassificationProvenance {
  USER
  IMPORT
  INHERITED
  AI_SUGGESTED
}

type IabTaxonomyNode {
  id: ID!
  iabUniqueId: String!
  axis: IabTaxonomyAxis!
  name: String!
  tier1: String!
  tier2: String
  tier3: String
  tier4: String
  depth: Int!
  description: String
  deprecated: Boolean!
}

type ContentIabClassification {
  axis: IabTaxonomyAxis!
  rank: Int!
  node: IabTaxonomyNode!
  provenance: ClassificationProvenance!
  confidence: Float
}

# Added to Content (batched via per-request dataloader; only resolved when selected by a LibCol_* fragment or details modal)
extend type Content {
  iabClassifications: [ContentIabClassification!]!
}

# Added to ContentFilter (tree-aware for ABOUTNESS: passing a Tier 1 ID matches Tier 2..4 descendants)
extend input ContentFilter {
  iabAboutnessIDs: [ID!]
  iabEnvironmentIDs: [ID!]
  iabSourceIDs: [ID!]
  iabPurposeIDs: [ID!]
  iabFormatIDs: [ID!]
}
```

### 5.2 Default Columns — New `website` View & Enriched `webpage` View

Today `ColumnView` (`frontend/src/lib/utils/grid-config.ts`) defines `'movie' | 'book' | 'webpage' | 'claim' | 'general'`. Filtering to `WEBSITE` currently falls back to `general` (YouTube columns). This design adds a dedicated **`website`** view and enriches **`webpage`** with IAB columns.

All column sets respect the **1212px desktop container budget** and Perspectize's `xs / sm / md / lg` responsive tier rules (`libraryColumns/definition.ts`).

#### A. New solo `website` `ColumnView` default columns

| Tier | Column (`colId`) | Kind | Value displayed | Hover tooltip / details |
|---|---|---|---|---|
| `xs` | ◎ Perspectize (`perspectize`) | pinned chrome | — | existing |
| `xs` | Website (`item`) | pinned item | `name` + favicon/image | header adapts to "Website" |
| `sm` | **Topic** (`iabTopic`) | pill | Primary Aboutness `name` (or `tier1`, see D2) | Full `Tier 1 › Tier 2 › Tier 3 › Tier 4` breadcrumb + secondary topics + v3.2 description |
| `sm` | **Environment** (`iabEnvironment`) | pill | Primary Environment vector (e.g., *Forum/Community*, *Editorial/Professional*, *Marketplace/eCommerce*, *Utility/Online Tool*) | Vector definition + secondary environment if any |
| `md` | **Subtopic** (`iabSubtopic`) *(if D2 chooses split Tier 1 / Tier 2)* | text/pill | Primary Aboutness `tier2` (empty `—` if classified at Tier 1 only) | Full breadcrumb |
| `md` | **Source** (`iabSource`) | pill | Content Source vector (*Professionally Produced*, *User Generated*, *Aggregated/Curated*) | Vector definition |
| `lg` | **Format** (`iabFormat`) | pill | Primary Media Format (*Textual*, *Video*, *Audio*, *Mixed*, *Interactive*) | All formats on hover |
| `lg` | **Category** (`category`) | pill | Existing Wikidata `primaryCategory` | Existing Wikidata popover |
| *Picker only* | **Purpose** (`iabPurpose`), **Full IAB Path** (`iabPath`), **Language** (`webLang`), **Date Added** (`createdAt`) | data | Optional columns toggleable in `ColumnPickerDialog` | — |

#### B. Enriched solo `webpage` `ColumnView` default columns

Currently `webpage` defaults to: `perspectize` (`xs`), `item` (`xs`), `category` (`sm`), `webSite` (`sm`), `webPublished` (`md`), `webLabels` (`lg`).

Proposed enriched `webpage` defaults:

| Tier | Column (`colId`) | Kind | Value displayed | Change from today |
|---|---|---|---|---|
| `xs` | ◎ Perspectize (`perspectize`) | pinned chrome | — | unchanged |
| `xs` | Webpage (`item`) | pinned item | `name` + thumb/favicon | unchanged |
| `sm` | Site (`webSite`) | text | `siteName` else `domain` | unchanged |
| `sm` | **Topic** (`iabTopic`) | pill | Primary Aboutness label (full Tier 1–4 breadcrumb on hover) | **new default** |
| `md` | Published (`webPublished`) | date | `publishedAt` | unchanged |
| `md` | **Purpose** (`iabPurpose`) | pill | Content Type / Purpose (*News*, *Review*, *Academic/Research*, *Opinion*) | **new default** |
| `lg` | **Format** (`iabFormat`) | pill | Media Format (*Textual*, *Video*, *Audio*, *Interactive*) | **new default** |
| `lg` | **Category** (`category`) | pill | Wikidata `primaryCategory` | shifted `sm` → `lg` to stay inside 1212px (confirm in D7) |
| *Picker only* | **Subtopic** (`iabSubtopic`), **Environment** (`iabEnvironment`), **Source** (`iabSource`), **Labels** (`webLabels`), **Roles** (`webRoles`), **Author** (`webAuthor`) | data | Available in `ColumnPickerDialog`; `webLabels` moves to picker (or stays `lg` when user has a saved layout / imported blog) | `webLabels` picker-only unless D7 keeps it at `lg` |

> **Field selection fragment:** All `iab*` columns share one small named fragment (e.g., `fragment LibCol_iab on Content { iabClassifications { axis rank provenance node { id iabUniqueId name tier1 tier2 tier3 tier4 depth description } } }`) — or per-column fragments deduplicated by `buildTableQuery` — so views like `movie`, `book`, `claim`, and `general` never query `content_iab_classifications`.

### 5.3 Display & UX Conventions

- **Never show raw IAB IDs in grid cells or tiles.** Cells display `node.name` (or `tier1` for a dedicated Tier 1 column). URL filter parameters (`f.iabtopic=596`, `f.iabenv=1003`) use stable `iabUniqueId` values so bookmarked links survive label renames, while `FilterChips` resolve them to human-readable labels.
- **Breadcrumb hover tooltips (`tooltipSpec.ts`):** Hovering an `iabTopic` cell shows the complete hierarchy (`Technology & Computing › Artificial Intelligence`), any secondary topics, provenance badge if AI-suggested, and the v3.2 description.
- **Empty state:** Unclassified items display `—` (`EMPTY_VALUE`) with a hover hint ("No IAB topic set yet."), honoring Perspectize's *Missing is not zero* rule.
- **Searchable hierarchical picker (Add dialog & Details modal):**
  - Never a flat 751-item `<select>`.
  - Provide a searchable combobox that matches against `name`, `tier1..tier4`, and `description`, rendering each candidate with its breadcrumb (`Automotive › Electric Vehicles`) and letting the user pick at any depth (Tier 1 through Tier 4) without being forced to pick a leaf if a broader Tier 1/2 is more accurate.
  - Vectors (`Environment`, `Source`, `Purpose`, `Format`) have small controlled vocabularies (~5–15 values each) and work well as clean single/multi-select pill pickers.
- **Details modal (`WebPageTiles.svelte` & Website details):**
  - Show a dedicated **Classification (IAB)** group or stat tiles: Primary Topic (full `Tier 1 › Tier 2 › …` breadcrumb + secondary chips), Environment, Source, Purpose, Format — only showing populated tiles (or an "Edit classification" trigger when empty, matching Wikidata Category).
- **Sorting & Filtering:**
  - **Filtering:** Server-side (`All Items` mode) and client-side (`Loaded` mode + mobile card list). Aboutness filters match the selected node **and all of its descendants** (e.g., filtering by *Business and Finance* matches *Personal Finance* and *Investing*).
  - **Sorting:** Client-side sort on primary `tier1` / `name` (alphabetical, empty last via `labelComparator`); optional server-side sort on primary `tier1` if real usage justifies an expression/join sort later.

---

## 6. Assignment Flows & Future AI Classification (Jeeves)

1. **Manual selection (v1):**
   - **Add Content dialog:** Optional collapsible "Classification (IAB)" section after URL preview loads (never required to save — keeps adding a link fast).
   - **Details modal / inline cell click:** Set or edit IAB classifications on an existing `WEBSITE` or `WEB_PAGE` (matching how Wikidata `primaryCategory` can be set from the grid or details modal — subject to permission decision D5).
2. **File imports (`CANDIDATE_FILE`):**
   - Allow optional `iabAboutnessIDs` / vector IDs inside `ImportFacts` so external scrapers or batch enrichment pipelines can stage pre-validated IAB IDs with `provenance = 'IMPORT'`. Invalid IDs refuse the staged file cleanly, matching existing import validation.
3. **Future Jeeves AI auto-classification (not in v1):**
   - Because v3.2 ships official LLM classification descriptions and `content_iab_classifications` stores `provenance = 'AI_SUGGESTED'` + `confidence`, Jeeves can later propose classifications in the Add dialog or batch-suggest on unclassified items without ever silently overwriting `USER`-verified rows.

---

## 7. Phased Rollout Sketch (for Future Planning Pass)

When approved, a superpowers `writing-plans` session should split this into small, dark-backend PRs:

1. **PR 1 — Taxonomy reference data & migrations (dark backend):** Vendor pinned TSVs + `VERSION.json`; add `iab_taxonomy_nodes` and `content_iab_classifications` migrations (written only, never applied in dev); add parser + idempotent seed/sync CLI + unit tests.
2. **PR 2 — Backend services, dataloader, GraphQL API & filters (dark backend):** Dataloader for `Content.iabClassifications` (+1 query-count test, 0 queries when unselected), tree-aware `ContentFilter` predicates, `setContentIabClassifications` mutation, `iabTaxonomyNodes` search/browse query.
3. **PR 3 — Frontend `website` `ColumnView`, enriched `webpage` defaults & tooltips:** Add `website` to `ColumnView`, register `iabTopic` / `iabEnvironment` / `iabSource` / `iabPurpose` / `iabFormat` (and `iabSubtopic` per D2) with `LibCol_*` fragments, add filter URL codecs and cache-contract tests, update details modal tiles.
4. **PR 4 — Picker UI & import support:** Searchable hierarchical IAB picker in Details modal & Add dialog; optional `ImportFacts` IAB fields for `CANDIDATE_FILE`.

---

## 8. Decisions to Confirm Before Planning

| # | Question | Proposed default |
|---|---|---|
| D1 | Ship **both** Aboutness (751-node tree) and Descriptive Vectors (Environment, Source, Purpose, Format) in v1, or Aboutness only first? | **Both in v1**, because Environment/Source/Purpose/Format are what distinguish a *Forum* from a *Marketplace* or a *Review* from *News* (the core UX gap for `WEBSITE` and `WEB_PAGE`). |
| D2 | How should Aboutness appear in default columns: one **Topic** column (leaf name, full Tier 1–4 breadcrumb on hover) or **two** columns (`Topic (Tier 1)` + `Subtopic (Tier 2)`)? | **One `Topic` column on `webpage`** (saves width alongside Site/Published/Purpose/Format); **`Topic (Tier 1)` + `Subtopic (Tier 2)` on `website`** (websites have no Published/Author/Labels columns, so they have room for both). |
| D3 | How does IAB interact with existing `webPageRoles` (`BLOG_POST`, `SESSION_TRANSCRIPT`)? | **Keep both.** `webPageRoles` stays for Perspectize-specific workflows (`SESSION_TRANSCRIPT` has no IAB equivalent); no migration or removal of existing roles. |
| D4 | Should a `WEB_PAGE` filed under a classified `WEBSITE` inherit its parent's Environment/Source/Topic? | **Pre-fill (editable) in the Add dialog only, never silent runtime fallback.** Keeps every row's stored data explicit and honors *No rollup*. |
| D5 | Who may set/edit IAB classifications on an existing `WEBSITE` or `WEB_PAGE` row? | **Any signed-in user** (same collaborative model as Wikidata `primaryCategory`), with `assigned_by_user_id` recorded. Revisit if edit locking is needed. |
| D6 | Pin `Content Taxonomy 3.2.tsv` from `develop` now (`3.2-draft`), or start on ratified `3.1` and upgrade to `3.2` when finalized? | **Pin `3.2.tsv` at a recorded commit SHA** (3.2 is strictly additive over 3.1 with IDs 705–751 and ships LLM descriptions; upgrading to the final 3.2 tag will be a clean idempotent sync). |
| D7 | On `webpage` default columns, should Wikidata `Category` shift from `sm` to `lg` and `Labels` move to picker-only to stay comfortably inside 1212px? | Confirm during `content-type-preview` mockup pass before coding; verify actual column widths at `sm` / `md` / `lg`. |
| D8 | Allow multiple Aboutness topics per item (up to 3, `rank 0` = primary), or single primary topic only? | **Up to 3 ordered (`rank 0` = primary)** — matches multi-topic sites/articles while keeping grid display clean (grid shows primary; tooltip & details show all). |
| D9 | Should the `content_iab_classifications` table be open to all content types (e.g. future `PODCAST`, `YOUTUBE_VIDEO`) at the DB layer, even if the UI only exposes it on `WEBSITE` and `WEB_PAGE` in v1? | **Yes** — FK to `content(id)` is type-agnostic, so future content types get it with zero migration. |
