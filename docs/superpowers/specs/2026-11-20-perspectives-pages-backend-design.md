# Perspectives Pages (`/perspectives`): Backend Design

**Date:** 2026-11-20 (updated & reconciled 2026-12-30)
**Type:** feature (design spec; no code, no migration)
**Status:** Accepted and reconciled with `main` (including PR #890's public-only aggregates via `domain.Audience.CountsInAggregates()`, PR #1003's design decisions, and CodeRabbit's review findings from PR #1005). Implementation proceeds via dark backend (`feature/INI-751-perspectives-pages-backend`) + frontend (`feature/INI-751-perspectives-pages-frontend`).
**Route & Navigation:** `/perspectives` (nav label: `Perspectives`, with `By content` (`#751`) and `Perspectives` (`#752`) tabs)
**Issues:** [#751](https://github.com/CodeWarrior-debug/perspectize/issues/751) (`By content` tab: one row per content item, metric columns with a switchable aggregator), [#752](https://github.com/CodeWarrior-debug/perspectize/issues/752) (`Perspectives` tab: one row per perspective)
**Related:** [ADR 0002](../../adr/0002-sharing-model.md), [Multiple perspectives per content](2026-09-29-multiple-perspectives-per-content-design.md), [Perspectives glossary](../../glossary/perspectives/GLOSSARY.md), [Query budget](../../../.docs/QUERY_BUDGET.md), [Release approaches](../../../.docs/RELEASE_APPROACHES.md)

This is the backend half. A parallel UI and desktop design works from the same issues; [What the frontend designs must assume](#8-what-the-frontend-designs-must-assume) is the contract the two reconcile on.

Every claim about existing code cites a file and function. Anything not checked against code or data is marked **guess** or **unverified**.

---

## 0. Summary

1. **Metric × aggregator, never a field per pair.** A metric is a registry entry (four standard dimensions, eight optional dimensions stored in `custom_fields`, or a feeling's intensity). An aggregator is an enum. Both are GraphQL enums, so the whitelist is the schema itself. No client string ever reaches SQL as an identifier.
2. **#751 (`By content`) is one new query, `contentMetrics`.**
   - It returns content rows with one cell per requested metric column (`value`, `n`, `lowSample`, `mine`).
   - **Each column has exactly one aggregator.** That aggregator is what the cell shows, sorts on, and filters on, in SQL.
   - Aggregators for v1 are `COUNT`, `AVG`, `MEDIAN`, `MIN`, `MAX`, and `STDDEV` (no `SUM`).
   - An optional **`gatherAll`** mode also returns every aggregator for each column's metric in `cell.all`, for tooltips only. Sort and filter stay on the column's single selected aggregator.
   - Forward and backward cursor pagination (`first`/`after`, `last`/`before`) goes through `domain.ResolvePage` + `listPage`.
   - It costs **one statement** for any number of columns, with or without `gatherAll`.
3. **#752 (`Perspectives`) extends the existing `perspectives` query.**
   - It adds additive `scope` (`MINE` / `PUBLIC`), `contentTypes`, `search`, `metricRanges`, `metricSort`, and `Perspective.metricValues`. It shares `MetricRefInput` and `MetricRangeInput` with #751.
   - Omitted `scope` preserves the existing `RestrictToPublicOrOwner` behavior needed by Compare and existing callers; the `#752` frontend explicitly sends `scope: MINE` as its UI default.
4. **Public-only aggregates, no privacy minimum-count locks in v1.**
   - PR #890 already landed `domain.Audience.CountsInAggregates()` (public-only aggregates) on `main`, so slice **B0 is already complete**.
   - `ContentMetricsScope` has **`EVERYONE`** (default: public perspectives, one vote per user per content, public row wins) and **`MINE`** (viewer's own perspectives, one per content, public row first).
   - `INCLUDE_OPTED_IN_PRIVATE` and `MetricCell.suppressed` are deferred until a future "Allow in aggregates" spec exists (not exposed in the v1 schema).
   - There is no privacy minimum-count locking or masking in the aggregate UI; `lowSample` (`n < 3`) is a subtle UX hint only, and `STDDEV` is `null` when `n < 2`.
   - Under `EVERYONE`, the viewer's own value (public if present, else private) comes back separately as `mine`.
5. **No migration and no new index for v1.** `idx_perspectives_content_id` (000029) and `uq_perspectives_user_content_privacy` (000038) cover the access paths. An index is added later only with `EXPLAIN` evidence.
6. **Dark backend rollout.** Backend slices (B1 → B2/B2b → B3) merge additively to `main` while nothing calls them; the frontend integrates on `feature/INI-751-perspectives-pages-frontend`.

---

## 1. Facts this design rests on (verified)

| Fact | Where |
|---|---|
| Ratings are `valid_integer_range` (0–10000), nullable | `000004_add_perspectives_users.up.sql`; `domain.RatingMin/RatingMax` |
| A user has at most one public and one private perspective per content: partial unique index `(user_id, content_id, privacy) WHERE content_id IS NOT NULL` | `000038_perspectives_unique_per_user_content_privacy.up.sql`; `gorm_perspective_repository.go` |
| Aggregates are public-only: `domain.Audience.CountsInAggregates()` returns `a.Privacy == domain.PrivacyPublic`, rendered via `perspectiveAudience.aggregateSQL` and `statsScopeSQL` | `core/domain/audience.go`; `postgres/audience_sql.go` (landed in PR #890) |
| `AggregateByContentIDs`, `FeelingStats`, and `CustomFieldStats` already scope to public perspectives (on readable content for stats) | `GormPerspectiveRepository.AggregateByContentIDs/FeelingStats/CustomFieldStats` |
| `CountVisibleByContentIDs` counts rows readable by the viewer via `perspectiveAudience.readableSQL` (matching `perspectives` list) | `GormPerspectiveRepository.CountVisibleByContentIDs` |
| `feelings` is `jsonb[]` (unnested with `unnest`). Intensity uses the rating scale | `000019_add_perspective_feelings.up.sql`; `domain.FeelingEntry` |
| Optional dimensions are written as `custom_fields.<lowercase key>: number` in storage units (`0–10000`). The list of eight keys exists **only in the frontend** (`AVAILABLE_FIELDS`) | `PerspectivePopover.svelte buildCustomFields`; `RatingInput.svelte`; `AddFieldSearch.svelte` |
| The backend does **not validate** `custom_fields` values: any JSON is stored as sent | `PerspectiveService.Create/Update` |
| Cursor pagination goes through `domain.ResolvePage` + `listPage`, supporting both forward (`first`/`after`) and backward (`last`/`before`) paging. `gorm-cursor-paginator` v2.7.0 appends keyset predicates with `Where(...)`; computed sort keys use `SQLRepr` + `NULLReplacement` + `computedSortSelects` | `core/domain/pagination.go ResolvePage`; `postgres/paging.go listPage`; `helpers.go contentSortRule`, `addedBySortExpr`, `computedSortSelects` |
| Content list folds `totalCount` into the page statement as a scalar subquery (1 round trip, plus 1 extra only for an empty page past the end) | `GormContentRepository.List`; `test/roundtrips/content_test.go TestListContentGrid` |
| The `perspectives` list sorts only on `CREATED_AT` / `UPDATED_AT`, filters only on `userID`, `contentID`, and `privacy`, and issues a **separate** `COUNT` when `includeTotalCount` | `buildPerspectiveSortRules`; `domain.PerspectiveFilter`; `GormPerspectiveRepository.List` |
| `LIST_CONTENT` is prefetched anonymously before Clerk loads, so it must select no field that depends on the viewer | `frontend/CLAUDE.md` (First-load performance) |
| Aggregate cache keys carry the viewer: `queryKeys.content.aggregates(id, viewerId)` | `frontend/src/lib/queries/keys.ts` |

---

## 2. The metric × aggregator model

### 2.1 Metric registry

A metric has **at most one numeric value per perspective**, on the rating storage scale (`0–10000`).

| Kind | Members | Source expression (per perspective row) |
|---|---|---|
| Standard dimension | `QUALITY`, `AGREEMENT`, `IMPORTANCE`, `CONFIDENCE` | the column itself (`NULL` = not rated) |
| Optional dimension | `ORIGINALITY`, `CLARITY`, `DEPTH`, `ENTERTAINMENT`, `RIGOR`, `RELEVANCE`, `BIAS`, `ACTIONABILITY` | `custom_fields -> '<key>'` **only when** `jsonb_typeof = 'number'` and `::numeric BETWEEN 0 AND 10000` (nested `CASE`, then `::float8`). Otherwise `NULL` |
| Feeling intensity | `FEELING` + a feeling key `{emoji, label?}` | `MAX(intensity)` over that perspective's matching `feelings` entries (`NULL` when absent) |

- `domain.Metric` (typed string, UPPERCASE) and `domain.MetricRegistry` live in `core/domain`, mirrored as the GraphQL `PerspectiveMetric` enum.
- The eight optional-dimension keys move from frontend-only to backend-owned, with a frontend sync test failing if `AddFieldSearch.svelte` (`AVAILABLE_FIELDS`) and the backend enum drift (excluded from Stryker per `frontend/CLAUDE.md` because it reads outside `frontend/`).
- Feelings stay open-ended: emoji and label are **bind parameters**, never identifiers, matching `FeelingStats`.

### 2.2 Aggregators

| Aggregator | SQL | Meaning | Ships in v1? |
|---|---|---|---|
| `COUNT` | `COUNT(x)` | how many contributors set this metric (skips `NULL`s, returns raw count ≥ 0) | yes |
| `AVG` | `AVG(x)` | mean (storage units `0–10000`) | yes |
| `MEDIAN` | `percentile_cont(0.5) WITHIN GROUP (ORDER BY x)` | robust centre; works with `GROUP BY` | yes |
| `MIN` / `MAX` | `MIN(x)` / `MAX(x)` | extremes | yes |
| `STDDEV` | `STDDEV_POP(x)` | population standard deviation, matching `FeelingStats` (`NULL` when `n < 2`) | yes |
| `SUM` | — | total | **no** |

- **No `SUM`:** over 0–10 ratings, sum mixes popularity with rating (`count × mean`), which `COUNT` and `AVG` show separately. Keep `SUM` out of `MetricAggregator`; the registry declares `AllowedAggregators` per metric kind so future count-type metrics can opt in additively.
- **One aggregator per column; `gatherAll` for tooltips:** each column carries one aggregator (what the cell shows, sorts on, and filters on). With `gatherAll: true`, `cell.all` returns every v1 aggregator (`count`, `avg`, `median`, `min`, `max`, `stddev`) for that column's metric, for tooltips only. `gatherAll` never widens sort or filter.

### 2.3 Whitelist rule (SQL injection)

- `PerspectiveMetric` and `MetricAggregator` are GraphQL enums bound directly to domain types in `gqlgen.yml` (no switch-based string conversion).
- The repository maps each `(metric, aggregator)` to compile-time constant SQL fragments from Go maps (`metricSourceSQL`, `aggregatorSQL`).
- Custom-field keys come from the registry; feeling emoji/label are bind parameters; column aliases are positional (`m0`, `m1`, …).
- A unit test runs every registry entry × every allowed aggregator through the builder, asserting no input-derived identifier appears in SQL and `EXPLAIN` parses it.

---

## 3. GraphQL contract

### 3.1 Shared types (used by #751 and #752)

```graphql
# Metric registry. Optional dimensions are read from perspectives.custom_fields.
enum PerspectiveMetric {
  QUALITY
  AGREEMENT
  IMPORTANCE
  CONFIDENCE
  ORIGINALITY
  CLARITY
  DEPTH
  ENTERTAINMENT
  RIGOR
  RELEVANCE
  BIAS
  ACTIONABILITY
  FEELING
}

enum MetricAggregator {
  COUNT
  AVG
  MEDIAN
  MIN
  MAX
  STDDEV
}

# Which feeling a FEELING metric reads: exact emoji grapheme, optional
# case-insensitive label (same matching as feelingStats).
input FeelingKeyInput {
  emoji: String!
  label: String
}

# One metric. `feeling` is required when metric is FEELING and rejected otherwise.
input MetricRefInput {
  metric: PerspectiveMetric!
  feeling: FeelingKeyInput
}

# Inclusive range on a raw metric value, in storage units (0-10000).
# One-sided bounds are supported (min only, max only, or both).
# Rows where the value is missing never match.
input MetricRangeInput {
  metric: MetricRefInput!
  min: Float
  max: Float
}
```

### 3.2 #751: `contentMetrics`

```graphql
input MetricColumnInput {
  metric: MetricRefInput!
  aggregator: MetricAggregator!
}

# Inclusive range on an aggregated value, applied after aggregation.
# One-sided bounds are supported (min only, max only, or both).
# Rating-valued aggregators (AVG, MEDIAN, MIN, MAX, STDDEV) use storage units (0-10000).
# COUNT uses raw non-negative count values (>= 0, not scaled by 1000, not capped at 10000).
# Missing/null cells never match.
input MetricColumnRangeInput {
  column: MetricColumnInput!
  min: Float
  max: Float
}

# Exactly one of `column` or `contentField`. The column need not be among the
# requested `columns`; it is computed for sorting either way.
input ContentMetricsSortInput {
  column: MetricColumnInput
  contentField: ContentSortBy
  order: SortOrder!
}

# Which perspectives feed the aggregates.
enum ContentMetricsScope {
  # Public perspectives by anyone, one vote per user per content (the public
  # row). Private rows never count.
  EVERYONE
  # The viewer's own perspectives only, one per content (public row first,
  # else the private one). Requires sign-in; empty page when anonymous.
  MINE
}

# Every allowed aggregator for one cell's metric, over the same contributors
# and with the same gating as `value`. Returned only when gatherAll is true.
# For display (tooltip) only: sort and filter never read these.
type MetricAggregates {
  count: Int!
  avg: Float
  median: Float
  min: Float
  max: Float
  # Null when count < 2.
  stddev: Float
}

type MetricCell {
  # Aggregated value: storage units (0-10000) for rating aggregators, or raw
  # count for COUNT. Null when nothing to aggregate (n = 0) or when STDDEV has
  # n < 2. COUNT is never null: it is n.
  value: Float
  # Contributors behind this cell: distinct users who set this metric.
  n: Int!
  # True when n is below the low-sample threshold (3). A subtle UX hint only.
  lowSample: Boolean!
  # The viewer's own value for this metric on this content (their public
  # perspective if they have one, else their private one). Null when
  # anonymous or unset. Under EVERYONE it is never part of `value`.
  mine: Float
  # Every aggregator for this metric; null unless gatherAll was requested.
  all: MetricAggregates
}

type ContentMetricsRow {
  content: Content!
  # Distinct users with a perspective in the population on this content.
  contributors: Int!
  # One cell per requested column, same order as the request.
  cells: [MetricCell!]!
  # The viewer's own perspective that `mine` reads from, if any.
  minePerspectiveID: ID
  minePrivacy: Privacy
}

type ContentMetricsPage {
  items: [ContentMetricsRow!]!
  pageInfo: PageInfo!
  totalCount: Int
  # Echoes the scope the numbers were computed over, for labels.
  scope: ContentMetricsScope!
}

extend type Query {
  contentMetrics(
    # One aggregator per column: it is what the cell shows, sorts, and filters on.
    columns: [MetricColumnInput!]!
    filter: ContentFilter
    columnRanges: [MetricColumnRangeInput!]
    # Only content with at least this many contributors (default 0 = all).
    minContributors: Int = 0
    sort: ContentMetricsSortInput
    first: Int = 25
    after: String
    last: Int
    before: String
    includeTotalCount: Boolean = false
    scope: ContentMetricsScope = EVERYONE
    # Also fill MetricCell.all with every aggregator for each column's metric.
    gatherAll: Boolean = false
  ): ContentMetricsPage!
}
```

**Design notes:**

- **Why a top-level query and not `Content.metrics(columns)`:** server-side sort and filter on aggregated values require aggregation inside the list query; also, `contentMetrics` depends on the viewer (`mine`, content visibility) and must stay out of `LIST_CONTENT`, which is prefetched anonymously.
- **Reusing `ContentFilter`** gives the page all existing Library filters (type, search, person, movie/book columns, dates, `addedByUsername`). The UI should use `minContributors` rather than `ContentFilter.minPerspectiveCount`.
- **Provisional limits** (to measure via k6 per `.docs/CAPACITY_TESTING.md`):
  - `columns`: 1–12 entries; with `gatherAll: true`, 1–8 entries.
  - **Distinct `FEELING` cap:** at most **4** distinct feelings normally, and at most **2** distinct feelings with `gatherAll: true`, counting **every distinct feeling across `columns`, `columnRanges`, AND `sort.column`** (since `columnRanges` and `sort.column` can reference feelings not in `columns`, each requiring a feeling CTE).
  - Pagination (`first`/`last`/`after`/`before`): validated by `domain.ResolvePage` (`1 <= first/last <= MaxPageSize` [100], `after` and `before` mutually exclusive, `last` requires `before`).
- **`scope`**: defaults to `EVERYONE`. `MINE` with no signed-in viewer returns an empty page and issues no SQL. `INCLUDE_OPTED_IN_PRIVATE` and `MetricCell.suppressed` are **not** in the v1 schema and wait for a future "Allow in aggregates" spec.
- **Sort stability:** `m.id` tie-breaker follows the sort direction (same as `buildContentSortRulesMulti`). Multi-column metric sort is omitted from v1.

### 3.3 #752: extend `perspectives`

All additive. Existing callers send none of the new arguments and see no change.

```graphql
enum PerspectiveScope {
  # The viewer's own perspectives, public and private. Empty when anonymous.
  MINE
  # Public perspectives by anyone (including the viewer's public ones).
  PUBLIC
}

input PerspectiveFilter {
  userID: IntID
  contentID: IntID
  privacy: Privacy
  # new:
  scope: PerspectiveScope
  contentTypes: [ContentType!]
  # Optional case-insensitive substring match (ILIKE) on content title,
  # perspective description, or review.
  search: String
  metricRanges: [MetricRangeInput!]
}

# When set, takes priority over sortBy/sortOrder.
input PerspectiveMetricSortInput {
  metric: MetricRefInput!
  order: SortOrder!
}

extend type Query {
  # existing args unchanged, plus:
  # perspectives(..., metricSort: PerspectiveMetricSortInput): PaginatedPerspectives!
}

extend type Perspective {
  # This perspective's own value for each requested metric, in request order,
  # read through the same registry as contentMetrics (non-numeric or
  # out-of-range custom_fields read as null). Computed from the loaded row: no SQL.
  metricValues(metrics: [MetricRefInput!]!): [Float]!
}
```

- **API default vs `#752` frontend default:**
  - **API default (omitted `scope`):** preserves the existing `RestrictToPublicOrOwner` behavior (public rows + viewer's own rows), which Compare and existing callers rely on.
  - **`#752` frontend default:** the `Perspectives` tab UI explicitly sends `scope: MINE` by default (switching to `PUBLIC` when selected by the user).
  - **`MINE`:** `user_id = viewer` (derived from `auth.ForContext`, ignoring any `filter.userID`). Empty page and no SQL when anonymous.
  - **`PUBLIC`:** `privacy = 'public'`, plus the existing content-privacy `EXISTS`.
- **No de-duplication** on this page: a user's public and private rows on one content remain two rows (`privacy` distinguishes them).
- **Drill-down from `#751`:** `perspectives(filter: {contentID, scope: PUBLIC})`, plus the viewer's own via `scope: MINE` or `minePerspectiveID`.

### 3.4 Hexagonal boundaries (signatures only)

Domain types in `core/domain/perspective_metrics.go`:

```go
// core/domain/perspective_metrics.go
type Metric string              // QUALITY ... FEELING
type MetricAggregator string    // COUNT, AVG, MEDIAN, MIN, MAX, STDDEV
type ContentMetricsScope string // EVERYONE, MINE

type FeelingKey struct { Emoji string; Label *string }
type MetricRef struct { Metric Metric; Feeling *FeelingKey }
type MetricColumn struct { Ref MetricRef; Aggregator MetricAggregator }
type MetricColumnRange struct { Column MetricColumn; Min, Max *float64 }
type MetricRange struct { Ref MetricRef; Min, Max *float64 }

type ContentMetricsSort struct {
	Column       *MetricColumn
	ContentField *ContentSortBy
	Order        SortOrder
}

type ContentMetricsParams struct {
	Columns           []MetricColumn
	Filter            *ContentFilter
	ColumnRanges      []MetricColumnRange
	MinContributors   int
	Sort              ContentMetricsSort
	First             *int
	After             *string
	Last              *int
	Before            *string
	IncludeTotalCount bool
	Scope             ContentMetricsScope
	GatherAll         bool
	ViewerID          *int // from auth.ForContext, never client input
	// Set by the service from policy, not by callers:
	LowSampleBelow int
}

type MetricCell struct {
	Value     *float64
	N         int
	LowSample bool
	Mine      *float64
	All       *MetricAggregates // nil unless GatherAll
}

type MetricAggregates struct {
	Count                         int
	Avg, Median, Min, Max, StdDev *float64
}

type ContentMetricsRow struct {
	Content           *Content
	Contributors      int
	Cells             []MetricCell
	MinePerspectiveID *int
	MinePrivacy       *Privacy
}

type ContentMetricsPage struct {
	Items       []*ContentMetricsRow
	HasNext     bool
	HasPrev     bool
	StartCursor *string
	EndCursor   *string
	TotalCount  *int
	Scope       ContentMetricsScope
}

// Validate checks registry membership, allowed-aggregator table, feeling
// presence, column caps (lower with GatherAll), distinct feeling cap across
// Columns + ColumnRanges + Sort.Column (4 normal / 2 GatherAll), pagination via
// ResolvePage, and range bounds (COUNT bounds >= 0 with no 10000 cap;
// rating-valued aggregators and MetricRange in 0-10000; min <= max when both set).
func (p ContentMetricsParams) Validate() error

// ValueOf reads one perspective's value for a metric through the registry
// (used by Perspective.metricValues and by tests as the reference oracle).
func (p *Perspective) ValueOf(ref MetricRef) *float64
```

New repository and service ports (avoiding breaking existing `PerspectiveRepository` mocks):

```go
// core/ports/repositories/perspective_metrics_repository.go
type PerspectiveMetricsRepository interface {
	ContentMetrics(ctx context.Context, params domain.ContentMetricsParams) (*domain.ContentMetricsPage, error)
}

// core/ports/services/perspective_metrics_service.go
type PerspectiveMetricsService interface {
	ContentMetrics(ctx context.Context, params domain.ContentMetricsParams) (*domain.ContentMetricsPage, error)
}
```

- `#752` extends `domain.PerspectiveFilter` (`Scope *PerspectiveScope`, `ContentTypes []ContentType`, `Search *string`, `MetricRanges []MetricRange`) and `domain.PerspectiveListParams` (`MetricSort *PerspectiveMetricSort`), keeping `PerspectiveRepository.List` unchanged.
- `PerspectiveService.ListPerspectives` enforces `scope: MINE` (nil viewer → empty page, 0 SQL; ignores `filter.UserID`). When `scope` is nil, `RestrictToPublicOrOwner` stays unchanged.
- `queryResolver.ContentMetrics` lives in `perspective.resolvers.go`; GraphQL ↔ domain mapping lives in `resolvers/helpers.go`. `ContentMetricsRow.content` is hydrated from the single SQL statement.

---

## 4. SQL strategy

### 4.1 One grouped statement (`contentMetrics`)

Shape of the statement (illustrative; `$n` are bind parameters):

```sql
SELECT m.*,
       (SELECT COUNT(*) FROM (<same m without keyset/limit>) t) AS total_count -- only when includeTotalCount
FROM (
  WITH vc AS (                       -- content the viewer may read, with ContentFilter applied
    SELECT content.* FROM content
    WHERE <ContentFilter predicates, reused from GormContentRepository.List>
      AND <applyContentVisibility(viewer)>
  ),
  votes AS (                         -- ONE vote per user per content
    SELECT DISTINCT ON (p.content_id, p.user_id)
           p.id, p.content_id, p.user_id, p.quality, p.agreement, p.importance,
           p.confidence, p.custom_fields, p.feelings
    FROM perspectives p
    JOIN vc ON vc.id = p.content_id
    WHERE <scope predicate>          -- EVERYONE: p.privacy = 'public'
                                     -- MINE:     p.user_id = $viewer
    ORDER BY p.content_id, p.user_id, (p.privacy = 'public') DESC, p.id
  ),
  agg AS (
    SELECT v.content_id,
           COUNT(*) AS contributors,
           AVG(v.quality)          AS m0_raw, COUNT(v.quality)          AS m0_n,
           STDDEV_POP(v.agreement) AS m1_raw, COUNT(v.agreement)        AS m1_n,
           AVG(<cf_num('clarity')>) AS m2_raw, COUNT(<cf_num('clarity')>) AS m2_n
           -- gatherAll only: extra aggregates emitted once per distinct metric
    FROM votes v GROUP BY v.content_id
  ),
  f0 AS (                            -- one CTE per distinct FEELING across columns, columnRanges, sort.column
    SELECT v.content_id, AVG(x.i) AS raw, COUNT(x.i) AS n
    FROM votes v
    CROSS JOIN LATERAL (
      SELECT MAX((f->>'intensity')::float8) AS i
      FROM unnest(v.feelings) f
      WHERE f->>'emoji' = $1 AND ($2::text IS NULL OR lower(f->>'label') = lower($2))
    ) x
    WHERE x.i IS NOT NULL
    GROUP BY v.content_id
  ),
  mine AS (                          -- viewer's own row, public first; absent when anonymous or scope=MINE
    SELECT DISTINCT ON (p.content_id) p.content_id, p.id, p.privacy, p.quality, ...
    FROM perspectives p JOIN vc ON vc.id = p.content_id
    WHERE p.user_id = $viewer
    ORDER BY p.content_id, (p.privacy = 'public') DESC, p.id
  )
  SELECT vc.*,
         COALESCE(agg.contributors, 0) AS contributors,
         jsonb_build_array(
           jsonb_build_object('v', <gate(m0)>, 'n', COALESCE(agg.m0_n, 0), 'mine', mine.quality
                              -- gatherAll only:
                              , 'all', jsonb_build_object('avg', agg.m0_avg, 'median', agg.m0_median,
                                       'min', agg.m0_min, 'max', agg.m0_max, 'sd', <gate_sd(m0)>)),
           ...
         ) AS cells,
         <gate(sort column)> AS sort_value,
         mine.id AS mine_perspective_id, mine.privacy AS mine_privacy
  FROM vc
  LEFT JOIN agg  ON agg.content_id = vc.id
  LEFT JOIN f0   ON f0.content_id  = vc.id
  LEFT JOIN mine ON mine.content_id = vc.id
) AS m
WHERE m.contributors >= $minContributors
  AND <one-sided or two-sided columnRanges on gated expressions>
  AND <keyset condition added by listPage>
ORDER BY COALESCE(m.sort_value, <null replacement>) <dir>, m.id <dir>
LIMIT $limit + 1;
```

Key choices and CodeRabbit #1005 safeguards:

- **The `votes` CTE (`DISTINCT ON (content_id, user_id)`) is the one-vote rule.**
  - `ORDER BY ... (privacy = 'public') DESC, p.id` ensures public row wins and tie-breaking is deterministic.
  - **`EVERYONE`:** `p.privacy = 'public'` (consistent with `domain.Audience.CountsInAggregates()`). Even where `000038` is not yet applied, `DISTINCT ON` prevents double-counting.
  - **`MINE`:** `p.user_id = $viewer`. Public row wins over private row on the same content (`n` ≤ 1 per content; `STDDEV` is always `null`). The `mine` CTE is skipped because `value` is already the viewer's own.
- **`gatherAll` stays one statement:** extra aggregates are emitted once per **distinct metric** in `agg` / feeling CTEs. `sort_value` and `columnRanges` read only the selected aggregator's gated expression, never `cell.all`.
- **Derived table + `domain.ResolvePage` + `listPage`:**
  - Wrapping the grouped query in `FROM (...) AS m` lets `minContributors`, `columnRanges`, and `listPage`'s `Where(...)` keyset conditions sit in outer `WHERE` clauses.
  - Both forward (`first`/`after`) and backward (`last`/`before`) pagination work uniformly through `domain.ResolvePage` + `listPage`.
- **One-sided `columnRanges`:**
  - Emit `<gated expr> >= ?` only when `min != nil` and `<gated expr> <= ?` only when `max != nil` (never `BETWEEN` with a missing bound). Null/missing gated cells never match either predicate.
- **`ContentMetricsSort.ContentField` outer alias (`m`):**
  - `contentSortRule` emits expressions containing table-qualified `content.` references (e.g., `ADDED_BY` via `addedBySortExpr` references `content.added_by_user_id`; others reference `content.id`, etc.).
  - Outside the derived table, `content` is not in scope—only `m` is. All content-column references in `ContentField` rules used by `contentMetrics` MUST be qualified against the outer alias `m` (e.g., `m.added_by_user_id`, `m.id`) so sorting and cursor keyset conditions execute cleanly across pages.
- **Custom fields (`cf_num(key)`):**
  - Uses a **nested `CASE`** so `jsonb_typeof` guards the numeric cast and `::numeric BETWEEN 0 AND 10000` guards against overflow/NaN/Infinity before casting to `::float8`:
    ```sql
    CASE
      WHEN jsonb_typeof(v.custom_fields -> 'key') = 'number' THEN
        CASE
          WHEN (v.custom_fields ->> 'key')::numeric BETWEEN 0 AND 10000
          THEN (v.custom_fields ->> 'key')::float8
        END
    END
    ```
  - Without the nested `CASE`, Postgres is not guaranteed to short-circuit `AND` inside a single `WHEN`, and non-numeric strings or out-of-range numbers could error the cast. Using `->` + `jsonb_typeof` also avoids the `?` operator GORM `Raw()` placeholder pitfall.
- **Feelings:** each distinct feeling across `columns`, `columnRanges`, and `sort.column` gets its own CTE with `MAX(intensity)` per perspective so a feeling listed twice in one perspective counts once.
- **Gating (`gate(mK)`):** `STDDEV` with `n < 2` → `NULL`; `COUNT` → `COALESCE(n, 0)` (never `NULL`); otherwise raw value (`NULL` when `n = 0`). Missing/`NULL` values sort **last** in both `ASC` and `DESC`.

### 4.2 Scale & Indexes

- **No new index in v1.** `idx_perspectives_content_id` (000029) covers `votes` by `content_id`; `uq_perspectives_user_content_privacy` (000038) or `idx_perspectives_user_created` (000029) covers `mine`; `vc` reuses content list paths.
- `indexes_test.go` adds a `votes`-shaped `EXPLAIN` test pinning `idx_perspectives_content_id`. Any covering partial index is deferred until `EXPLAIN (ANALYZE)` on production-sized data warrants it.

### 4.3 #752 SQL (`GormPerspectiveRepository.List`)

`GormPerspectiveRepository.List` adds:

- **`scope`:**
  - `MINE` → `user_id = viewer` (supersedes `RestrictToPublicOrOwner`).
  - `PUBLIC` → `privacy = 'public'`.
  - Omitted (`nil`) → preserves existing `RestrictToPublicOrOwner` behavior (public OR viewer's own).
  - Existing `perspectiveContentSQL` (`EXISTS` on readable content) applies in all cases.
- **`contentTypes`:** folds `c.content_type IN ?` into a content `EXISTS` check.
- **`search`:** case-insensitive `ILIKE` match (`%term%`) across content title (`c.title`), perspective `description`, or `review` (matching `EXISTS (SELECT 1 FROM content c ...)` so no row multiplication occurs).
- **`metricRanges`:** one-sided predicates — emit `<source expr> >= ?` only when `min != nil` and `<source expr> <= ?` only when `max != nil` (never `BETWEEN` with a missing bound). Uses the same `cf_num` nested `CASE` and feeling subquery as section 4.1.
- **`metricSort`:** `listPage` rule with `SQLRepr` = source expression, `NULLReplacement` so unrated rows sort last in both directions, and matching `computedSortSelects` alias.
- **Total count:** optionally fold into the page statement as a scalar subquery (matching `GormContentRepository.List`) to save 1 round trip.

---

## 5. Privacy & Public-Only Aggregates

1. **Public-only shared aggregates (B0 complete on `main`).**
   - PR #890 landed `domain.Audience.CountsInAggregates()` (`a.Privacy == domain.PrivacyPublic`) on `main`, and updated `AggregateByContentIDs`, `FeelingStats`, and `CustomFieldStats` to public-only.
   - Under `contentMetrics(scope: EVERYONE)`, only public perspectives contribute to `value` and `n`, reduced to one vote per user per content.
   - Private perspectives never enter the shared `value`. The viewer's own private-only rating on a content item appears only in `mine` for that viewer, keeping `value` identical for all viewers.
2. **`MINE` scope** returns only the viewer's own perspectives (public row winning if they hold both slots on a content). Never shared across viewers; anonymous callers receive an empty page.
3. **No privacy minimum-count locks or masking in v1.**
   - `INCLUDE_OPTED_IN_PRIVATE` and `MetricCell.suppressed` are deferred until a future "Allow in aggregates" spec exists (covering opt-in column, mutation, and any differencing rules).
   - `lowSample` (`n < 3`) is a subtle UX hint only (e.g., muted text or small-sample indicator), never a lock or mask.
   - `STDDEV` is `null` when `n < 2` (matching `FeelingStats`).
4. **Content privacy dominates.** `vc` applies `applyContentVisibility`, and `#752` applies `perspectiveContentSQL`, so perspectives on another user's private content never leak.
5. **Owner guards.** Viewer is always read from `auth.ForContext`; hidden rows are simply absent (never `FORBIDDEN`).
6. **ADR 0002 / Glossary housekeeping (separate docs cleanup):** ADR 0002 status/sections and the Perspectives glossary can be updated separately to note that `000038` and public-only aggregates (`CountsInAggregates`) are live on `main` while "Allow in aggregates" remains future work.

---

## 6. Query budget & verification

### 6.1 Statement counts per request (warm auth cache)

| Request | Statements | Notes |
|---|---|---|
| `contentMetrics`, any column count (1–12), `gatherAll: false/true`, `includeTotalCount: false/true`, `EVERYONE` or signed-in `MINE` | **1** | page + cells + `mine` + optional `total_count` in one statement |
| `contentMetrics` empty page past the end with `includeTotalCount: true` | **2** | extra `COUNT` fallback mirroring `GormContentRepository.List` |
| `contentMetrics(scope: MINE)` anonymous, or invalid input | **0** | rejected or empty page in service |
| `perspectives(scope: MINE, metricSort, metricRanges, search)` selecting `user` & `content` | **3** (or **4** if count not folded) | page, users loader, content loader |
| `perspectives(scope: MINE)` anonymous | **0** | empty page in service |
| `Perspective.metricValues` | **0** | computed in-memory via `Perspective.ValueOf` |

### 6.2 Tests to add

**Query-count tests (`internal/adapters/repositories/postgres/query_count_test.go`):**
- `TestQueryCount_ContentMetrics_OneStatementForAnyColumnCount` (1 and 12 columns → `AssertExactly(t, 1)`).
- `TestQueryCount_ContentMetrics_TotalCountFolded` (`includeTotalCount` → 1; empty page past end → 2).
- `TestQueryCount_ContentMetrics_GatherAllSameStatement` (8 columns with `gatherAll` → 1).
- `TestQueryCount_ContentMetrics_ScopeMine` (signed in → 1).
- `TestQueryCount_PerspectiveList_MetricSortAndRanges`.

**Service tests (`test/services/`):**
- Validation matrix: registry × aggregator, feeling presence, column caps (12 / 8), distinct feeling cap (4 / 2) counted across `columns` + `columnRanges` + `sort.column`, `COUNT` range bounds (`>= 0`, unscaled, uncapped at `10000`) vs rating range bounds (`0–10000`), one-sided bounds, `min <= max`, `domain.ResolvePage` rules → 0 repository calls on rejection.
- `contentMetrics(scope: MINE)` and `perspectives(scope: MINE)` when anonymous → 0 repository calls.
- Omitted `scope` on `perspectives` keeps `RestrictToPublicOrOwner = true`.

**Roundtrip tests (`test/roundtrips/`, real Postgres):**
- `TestContentMetricsPage`: 4 users, 6 columns including feeling & optional dimension, `includeTotalCount` → `h.roundTrips(1, …)`.
- `TestContentMetricsOneVotePerUser`: uses **distinct public and private values** for one user holding both slots on the same content to assert `contributors == 1`, `mine` reads from the public row, and the private value is absent from `value`; **private-only content** (user has only a private perspective) is tested separately to confirm it does not enter `EVERYONE` `value` and still populates `mine`. Another viewer sees the same `value` and `mine: null`.
- `TestContentMetricsBackwardPagination`: `last`/`before` pages via `domain.ResolvePage` + `listPage` match reversed forward traversal.
- `TestContentMetricsGatherAllDoesNotChangeOrder`: identical row order, `value`s, and page boundaries with/without `gatherAll`; `cell.all` matches single-aggregator queries.
- `TestContentMetricsScopeMine`: viewer's public row wins over their private row; other users' rows excluded.
- `TestContentMetricsSortByStddevAcrossCursor` & **`TestContentMetricsSortByContentFieldAddedByAcrossCursor`**: `first: 2` ASC and DESC across cursors, covering `m.added_by_user_id` qualification and nulls-last ordering.
- `TestContentMetricsOneSidedColumnRanges`: `min`-only and `max`-only on both rating aggregators (`0–10000`) and `COUNT` (e.g., `COUNT >= 2` or `COUNT > 10000` allowed).
- `TestContentMetricsBadCustomFieldValue`: `"clarity": "high"` and `99999` do not error the page and are skipped in `n`.
- `TestContentMetricsFeelingListedTwice`: same emoji twice in one perspective counts once.
- `TestContentMetricsPrivateContentHidden`: another user's private content never appears or contributes.
- `TestPerspectivesMetricSortScopeMineSearch`: `scope: MINE`, `search`, one-sided `metricRanges`, `metricSort` → `h.roundTrips(3, …)`.
- `indexes_test.go`: `votes`-shaped case pinning `idx_perspectives_content_id`.

### 6.3 Dataloaders

v1 needs **no new loader**: cells arrive with the row, and `ContentMetricsRow.content` is built from the same SQL statement.

### 6.4 Frontend cache contract

- **Key root:** `queryKeys.metrics.list({ viewerId, columns, filter, columnRanges, minContributors, sort, first, after, last, before, includeTotalCount, scope, gatherAll })`.
  - `viewerId` is in the key because `mine` and content visibility depend on the viewer; sign-out evicts `metrics.all()`.
  - Never prefetch anonymously in `+page.ts`.
  - `staleTime`: ~30–60 s.
- **Eviction (`metrics.lists()`):**
  - Perspective create, update, and delete invalidate `metrics.lists()`.
  - **Content create, update, import, and delete mutations** (`useAddBook`, `useAddPassage`, `useAddVideo`, `useAddMovie`, `useCreateWebPage`, `useUpdateSourceData`, `useImportItems`, and content delete) also invalidate `metrics.lists()`, alongside perspective mutations, with real-`QueryClient` `invalidationOutcome` tests.
  - `metrics.lists()` sits outside `content.lists()`, so unrelated Library invalidations don't refetch `/perspectives`.
- **`#752`** reuses `perspectives.lists()` under a `byQuery` key carrying `scope`, `contentTypes`, `search`, `metricSort`, `metricRanges`, and `viewerId`.

---

## 7. Semantics the API returns

- **Scale:**
  - Rating-valued aggregators (`AVG`, `MEDIAN`, `MIN`, `MAX`, `STDDEV`), `mine`, `cell.all` rating fields, and raw `metricRanges` are in **storage units (`0–10000`)**; the client divides by `1000` for display and multiplies by `1000` for range filters.
  - **`COUNT`** (both cell `value`/`n`/`all.count` and `MetricColumnRangeInput` bounds for `COUNT`) uses **raw non-negative counts** (not scaled by `1000`, not capped at `10000`).
- **Missing is not zero:** `value: null` means `n = 0` or `STDDEV` with `n < 2`. `COUNT` is never null (`0` is a true count).
- **Low sample:** `lowSample: true` when `n < 3` (subtle UX hint only; domain constant).
- **Sort & Filter:** null cells sort **last** in both directions and never match any `columnRanges` predicate (one-sided or two-sided).
- **Scope:** echoed on `ContentMetricsPage.scope` (`EVERYONE` / `MINE`).

---

## 8. What the frontend designs must assume

1. **Route & tabs:** `/perspectives` (nav label `Perspectives`) with `By content` (`#751`) and `Perspectives` (`#752`) tabs.
2. **Row unit (`#751`):** content item + `contributors` (distinct people) + `cells` in request order (`value`, `n`, `lowSample`, `mine`, optional `all`). Show `n = …` from `cell.n` (not `contributors`) and "yours" from `cell.mine`.
3. **One aggregator per column:** `COUNT`, `AVG`, `MEDIAN`, `MIN`, `MAX`, `STDDEV` (no `SUM`). Request `gatherAll: true` for tooltip `cell.all`; tooltips never drive sort or filter.
4. **Metrics & caps:** 4 standard + 8 optional dimensions (`AddFieldSearch`) + feelings. Max **12 columns** normally (**8** with `gatherAll`), and max **4 distinct feelings** normally (**2** with `gatherAll`) counted across `columns`, `columnRanges`, and `sort.column`.
5. **Scope (`#751`):** `EVERYONE` (default, public perspectives, one per person; viewer's private rating appears only in `mine`) and `MINE` (viewer's own perspectives, `n ≤ 1`, hide/disable `STDDEV`). `INCLUDE_OPTED_IN_PRIVATE` and `suppressed` do not exist in v1.
6. **Missing & low sample:** missing values are blank, never `0` (except `COUNT` = `0`); `STDDEV` is blank below `n = 2`. `lowSample` (`n < 3`) is a subtle UX hint only—no privacy locking or masking.
7. **Sort & filter:** server-side on any column; nulls sort last. Rating filter inputs scale display units ×1000; `COUNT` filter inputs pass raw non-negative integers unscaled. One-sided bounds (`min` only or `max` only) are supported.
8. **Pagination:** both forward (`first`/`after`) and backward (`last`/`before`) cursor pagination are supported.
9. **Cache key & invalidation:** key carries `viewerId`; no anonymous prefetch. Content create/update/import/delete mutations (`useAddBook`, `useAddPassage`, `useAddVideo`, `useAddMovie`, `useCreateWebPage`, `useUpdateSourceData`, `useImportItems`, delete) plus perspective create/update/delete all invalidate `metrics.lists()`.
10. **Drill-down & `#752` (`Perspectives` tab):**
    - Drill-down from `#751`: `perspectives(filter: {contentID, scope: PUBLIC})` plus viewer's own via `scope: MINE` or `minePerspectiveID`.
    - `#752` frontend explicitly sends `scope: MINE` by default (omitted API `scope` keeps `RestrictToPublicOrOwner` for Compare); supports `PUBLIC` alternative, `search`, `contentTypes`, `metricRanges`, and `metricSort`.
    - Optional-dimension non-numeric or out-of-range `custom_fields` read as `null` on both tabs.

---

## 9. Migrations, rollout, and slices

- **No migration in v1.** `000038` is handled gracefully by `votes` `DISTINCT ON` even in environments where the unique index is not yet applied.
- **Rollout ("dark backend"):**

| # | Slice | Kind | Contents |
|---|---|---|---|
| B0 | Public-only aggregates via `domain.Audience.CountsInAggregates()` | **complete on `main` (PR #890)** | `AggregateByContentIDs`, `FeelingStats`, `CustomFieldStats` scoped to public perspectives |
| B1 | Metric registry | dark | `domain` registry, enums, `Perspective.ValueOf`, `ContentMetricsParams.Validate`, `gqlgen.yml` bindings, frontend sync test |
| B2 | `contentMetrics` | dark | port + service + GORM repository, schema + resolver, `EVERYONE` & `MINE`, forward + backward pagination, query-count + roundtrip + index tests |
| B2b | `gatherAll` | dark | `MetricAggregates`, per-metric expressions, lower caps, order-invariance roundtrip (can ship inside B2) |
| B3 | `perspectives` extensions for `#752` | dark | `scope`, `contentTypes`, `search`, one-sided `metricRanges`, `metricSort`, `Perspective.metricValues`, optional count folding, tests |
| Future | Allow in aggregates | future spec + migration | separate spec required before exposing `INCLUDE_OPTED_IN_PRIVATE` / `suppressed` |
| F* | Frontend `/perspectives` (`#751` / `#752`) | `feature/INI-751-perspectives-pages-frontend` | `By content` & `Perspectives` tabs + cache invalidation |

---

## 10. Accepted decisions

| # | Decision | Outcome |
|---|---|---|
| D1 | Aggregate population | **`EVERYONE`** (default: public perspectives, one vote per user, public wins) and **`MINE`** (viewer's own, public first). `INCLUDE_OPTED_IN_PRIVATE` and `suppressed` deferred until a future "Allow in aggregates" spec. |
| D2 | Aggregators per column | **One aggregator per column** for display, sort, and filter (`COUNT`, `AVG`, `MEDIAN`, `MIN`, `MAX`, `STDDEV`; no `SUM`). `gatherAll: true` populates `cell.all` for tooltips only. |
| D3 | Existing aggregates (B0) | **Complete via PR #890** (`domain.Audience.CountsInAggregates()`). |
| D4 | Privacy locking / `lowSample` | **No privacy minimum-count locks or masking in v1.** `lowSample` (`n < 3`) is a subtle UX hint only; `STDDEV` is `null` when `n < 2`. |
| D5 | `#751` default filter | `minContributors: 1` recommended on frontend with an "include unrated" toggle; API defaults `minContributors: 0`. |
| D6 | `#752` scope default | **API omitted `scope` preserves `RestrictToPublicOrOwner`** (needed by Compare). **`#752` frontend explicitly sends `scope: MINE`** by default. |
| D7 | Metric registry | **Closed Go enum** (`PerspectiveMetric`, including the 8 optional dimensions) + open-ended `FEELING` via bind parameters. |
| D8 | Caps (provisional) | 12 columns / 4 distinct feelings normally; 8 columns / 2 distinct feelings with `gatherAll: true` (distinct feelings counted across `columns`, `columnRanges`, and `sort.column`). Pagination via `domain.ResolvePage` (`MaxPageSize = 100`). |
| D9 | `#752` `search` & total count | `PerspectiveFilter.search` supports `ILIKE` on content title, description, or review; folding `#752` total count into a scalar subquery is optional/supported. |

---

## 11. Not verified

- **Table sizes and planner cost** of 4 feeling CTEs and `gatherAll` `MEDIAN` on production-scale data (measure with k6 ramp before finalizing caps).
- **Whether `000038` is applied in every environment** (v1 `votes` `DISTINCT ON` remains safe either way).
- **Paginator + `WithAllowTupleCmp` interaction over `m.sort_value` and rewritten `m.*` `ContentField` rules:** to be verified by the cursor roundtrip tests in B2.
