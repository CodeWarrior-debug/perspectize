# Column-driven field selection for customizable tables

**Status:** approved; implemented by plan 2026-12-05-column-driven-field-selection
**Date:** 2026-12-05
**Scope:** frontend (SvelteKit). No backend or schema change expected.

## Intent

Every table with customizable columns asks GraphQL **only for the fields its chosen columns need**. One shared function builds the query from the chosen columns, and every such table must go through it. Overfetching fields nobody is looking at is treated as a defect.

The owner expects this to make the app **faster overall**. It must not make it slower. The change ships only if the measurements below show that.

### Why now

Measured on `origin/main` (2026-12-05): the Library's default YouTube view sends one `ListContent` request for 50 rows. The response is **106,754 bytes**. The request is identical whatever columns are chosen: switching on Description, Genre, Author and My overall sent no new request, and after a reload the request body was byte-identical. Of the 107 KB, **`description` is 61 KB (57%)**, and the Description column is hidden by default. `tags` is another 12 KB. Every row also carries the `movie`, `book`, `webPage` and `customFields` blobs, whatever the type filter. Field resolvers such as `primaryCategory`, which costs a batched lookup (one more SQL query per page), run whether or not their column is visible.

## Goals

1. **One builder function** (shared, generic) composes a table query from the chosen columns' fragments plus a base fragment.
2. **Library** builds its list query through it.
3. **Plan** gets a **column chooser** and builds its todo list query through the builder.
4. **Perspectives table** (#751/#752, not built yet) uses the builder from its first version. This spec sets the rule; that work follows it.
5. **The column chooser applies on Done or close, not per click.** The ticks are a draft. While the chooser is open, **the grid does not change**: no column shows or hides, and nothing is fetched or saved. Closing the chooser by Done, Escape, the × button or clicking outside commits the draft. Only then do the columns change, the layout get saved and any fetch run. (Owner's rule: "should not apply on the click of the column setting immediately, but upon either submit or picker exit." Today `ColumnPickerDialog` applies and saves each tick, and its hint says "Changes are saved for next time". Both change.)
6. **A rule that can't be skipped:** a test fails if a table list query is written by hand instead of built.
7. **Measured improvement:** before and after figures in the PR.

## Non-goals

- Field selection for queries that aren't customizable tables (details modal, pickers, Discover, Compare). They keep their own small fixed queries. They're already scoped to their use.
- Changing row counts or paging (#56 is separate).
- Backend changes, such as narrowing SQL `SELECT` columns. The gain from skipped field resolvers comes for free. Narrowing the SQL is a possible follow-up.
- Server-side persisted queries.

## Anti-goals (a failure even if it technically works)

- **Slower in practice:** e.g. a fetch on every column click, or a fetch when columns are only removed.
- **Blank cells or tiles** because a row was cached without a field a visible column, the card list, the details modal or an update needs.
- **A hand-maintained duplicate** of each column's needs in a second place, which would drift.
- **Losing current behaviour:** saved layouts per view, Reset to default, charts, export of visible columns, Loaded-mode sort and filter, the phone card list, Update source data, new rows appearing after Add.

## Approaches considered

| | Approach | Trade-off |
| --- | --- | --- |
| A | Field paths per column (`'primaryCategory.label'`), built into a query string | Smallest declarations, but the query exists only at runtime and paths aren't GraphQL, so typos surface only in a schema test |
| B | One fixed query with an `@include(if: $x)` switch per field group | Static query text, but about 40 switches for the Library and more for Plan. Each new column means editing the query, a variable and a mapping. Weakest guard against overfetch |
| **C (chosen)** | **A GraphQL fragment per column, composed by one builder** | Real, readable GraphQL; nesting is natural; every fragment and the built queries are checked against the schema in a unit test. A few more lines per column than A |

**The owner chose C.**

## Design

### 1. Column data needs live on the column

Each column definition carries a **fragment** for the fields it reads, on the row's GraphQL type.

- **Library:** a new property on `LibraryColumn` (`frontend/src/lib/utils/libraryColumns/definition.ts`), e.g. `data?: ColumnFragment`.
- **Plan:** the same on the Plan column metadata (`frontend/src/lib/utils/plan-grid-config.ts`, `PLAN_COLUMNS`), which becomes a registry of the same shape (see §6).

A `ColumnFragment` is a named GraphQL fragment on the row type, for example:

```graphql
fragment LibCol_views on Content { viewCount }
fragment LibCol_category on Content { primaryCategory { id label wikidataQid wikipediaUrl } }
```

**A column's fragment covers everything that column reads:** cell value, renderer, tooltip, client sort value, client filter value, chart, export text. A column with no data needs (the row chrome) has none.

### 2. The base fragment: fields needed whatever the columns

Each table also has a **base fragment** for the fields its own parts always read, whatever the columns:

- **Library base:** `id`, `contentType`, `name`, `displayTitle`, `url`, the row controls' needs (the `perspectize` column, the type icon), and the **phone card list's** fields. The card list (<860px) shows views, likes, image and similar regardless of the chooser. Option: fetch the card list's extra fields only in card mode (see §5).
- **Plan base:** `id`, `listPosition` (drag order), the edit-dialog trigger's needs, and whatever drag and drop or list mode reads.

The builder test (see §8) proves the base is enough: each table renders with **only** the base selected, with no runtime errors and every visible cell showing its empty value.

### 3. The builder

One generic function, e.g. `frontend/src/lib/queries/fieldSelection/buildTableQuery.ts`:

```ts
buildTableQuery({
  operationName: 'ListContent',
  rootField: 'content',             // with its arguments and pageInfo/totalCount wrapper
  base: LIBRARY_BASE_FRAGMENT,
  fragments: [...chosen columns' fragments, ...extra needs (§4)],
}): { query: string; fieldSetKey: string }
```

- **Fragments are de-duplicated by name.** The output is **deterministic**: fragments sorted by name, so the same set always gives the same text and key.
- **`fieldSetKey`** is a short, stable id of the fragment set: the sorted fragment names joined, or a hash of them. It goes into the TanStack `queryKey`, so a list cached with one field set is never read as if it had another.
- **The built query text is memoised per `fieldSetKey`**, so it isn't rebuilt on every render.
- **The paging and argument wrapper** (variables, `pageInfo`, `totalCount`) stays in one place per table, taken from today's `LIST_CONTENT` and `USER_TODOS`.

### 4. What else adds fragments (beyond visible columns)

The builder's input is **visible columns plus active needs**:

| Need | Source |
| --- | --- |
| Visible columns | the committed column layout for the current view, at every responsive tier (see below) |
| Active sorts | every column in the sort list. "Loaded" mode sorts client-side and must hold the value. All Items mode sorts on the server and adds nothing, but including it is harmless and simpler; builder's call |
| Active filters | every column with a URL filter. Loaded mode matches client-side |
| Charts switched on | chart columns' fragments, normally already visible |
| Card list | when in card mode (<860px), the card list's fragment (if not in the base) |

**Hidden-by-width columns:** a column the user chose but the current responsive tier hides is still visible at a wider width. **Decision (owner, provisional): include it.** A window resize must not trigger a fetch.

**Owner's reservation: mobile.** The cost of this rule lands on phones, where data and speed matter most:
- On a phone, Plan shows only Action, Item and Priority (`minTier: 'xs'`), but fetches every chosen column, including Comments, Start, End and Privacy.
- Below 860px the Library shows the card list, not the grid, yet still fetches every chosen grid column.
- Phones rarely cross tiers (rotation at most), so "resizing never fetches" buys little there.

So the rule stands for this work, with two conditions:
1. §9 measures a phone view too (Plan and Library at phone width). Report what the hidden columns cost there.
2. If that cost is material, the follow-up is **tier-scoped field sets with widen-only fetching**: select only what the current tier (or card mode) shows; widening across a tier fetches once; narrowing never does (the larger cached set is reused, as in §5). The builder keeps the tier as an input so this is a small change later, not a redesign.

### 5. When a fetch happens, and when it doesn't

- **Chooser committed (Done or close) with the field set grown:** the query key changes, so a fetch runs for the new set. While it loads, the grid shows the rows already loaded, with the new columns' cells loading (not blank), then fills them in. Exact loading look is the builder's call, consistent with the grid's existing loading state.
- **Field set shrank** (columns removed): **no fetch.** The loaded rows already carry a larger set. Implementation: when the new key's cache entry is empty but a loaded entry for the same list arguments holds a **larger** field set, use it as the new entry's initial data (TanStack `initialData`/`placeholderData` from the larger entry), marked fresh. The next natural refetch (staleness, paging, a filter change) uses the smaller set.
- **Field set unchanged:** nothing happens.
- **Sort or filter change:** as today, a new list fetch, now with the current field set.
- **Route prefetch** (`frontend/src/lib/queries/content/prefetchLibraryList.ts`, called from `routes/+page.ts` and `routes/content-library/+page.ts`) must compute the **same** field set as the page will, from the saved layout (`columnLayouts.ts`, localStorage, so browser-only) or the view's default columns. Otherwise the prefetch is wasted. Prefetch already runs browser-side before Clerk is ready; it reads the layout the same way the page does.
- **Viewer-scoped fields and the anonymous prefetch.** The prefetch runs anonymously, which is safe only while the list query selects no field the backend resolves per viewer (`frontend/CLAUDE.md`: `perspectiveCount`, `averageRating` and similar live in `GET_CONTENT_AGGREGATES` for this reason). **No Library column needs such a field today**: "My overall" and the other "My …" columns read the viewer's perspective map, not a row field. Rule: a column fragment that selects a viewer-scoped field is marked `viewerScoped: true`. When the field set includes one, **the anonymous prefetch is skipped** and the page fetches signed in, as normal. It never caches viewer data under an anonymous request. The test in §8.7 covers both cases. *(Builder-check answer: my call.)*

### 6. Plan column chooser

- **Plan gets a Columns button and chooser** like the Library's, with the same component behaviour: draft ticks, apply on Done or close, saved layout, Reset to default.
- **Make the chooser component generic** (it's `ColumnPickerDialog.svelte` today, Library-specific in its imports) so both tables use one component, fed a list of columns plus the current layout.
- **Plan's default columns** are today's: every column at its responsive tier (`planColumnsForTier`). The chooser lets the user hide or show any non-pinned column. Item and Action stay pinned. Builder's call, matching Library's pinned columns.
- **Plan layout persistence:** saved in localStorage like the Library's `columnLayouts.ts`, keyed per Plan view (table vs list mode, if they differ). Builder's call on the key, following the Library's.
- **Shared contract:** the column metadata (`PLAN_COLUMNS`) gets the same "column registry" shape as `LIBRARY_COLUMNS`: label, picker visibility, fragment, default visibility.

### 7. Rows outside the list: details, edits, inserts, updates

The list rows no longer hold every field. Each place that reused a list row as if it were complete must change:

| Place | Today | Change |
| --- | --- | --- |
| **Library details modal** (`ContentDetailsModal`, opened from a row) | reuses the loaded row | Show what the row has at once. Always fetch the full row with `GET_CONTENT_DETAILS` (`useContentDetails`, already exists) and fill in the rest. **Pre-fetch on row hover** (after a short delay) so it's usually ready on click |
| **Plan edit dialog** (`TodoDialog`, from a row) | reuses the row | Same pattern: fetch `USER_TODO_BY_ID` on open (and on hover), and show the form when it arrives. The form must not save fields it never loaded |
| **Update source data** (`useUpdateSourceData.ts`, `setQueriesData` into lists) | merges the mutation result into cached rows | Keep merging. **Never write fields into a row that its list's field set doesn't select** (or write them; extra fields are harmless). Never drop fields the list selects. The current "merge, don't replace" rule stays |
| **New content inserted into lists** (`contentCreatedEviction.ts`) | inserts the created row into library lists | A list whose field set needs fields the created row lacks: invalidate it (refetch) rather than insert a partial row. Otherwise insert as today |
| **Plan mutations** (create, update, delete, reorder) | the "one shape for list items, by-id and every mutation result" rule in `userTodos/index.ts` | Mutation results keep the **full** todo shape (they're single rows, cheap). Writing them into lists is safe because extra fields are harmless. Any optimistic patch must touch only fields the list selects or the mutation returns |
| **Perspective cache** (`perspectiveCache.ts`) | not a column-chosen table today | Unchanged now. The Perspectives table (#751) follows this spec when built |

**Row types:** `ContentItem` and `UserTodoItem` fields that a column fragment provides become **possibly absent** in list rows. The builder makes this explicit, e.g. a `ListRow<Base, Cols>` type or making those fields optional. Then a component that reads a field outside its column's fragment is a type error, not a silent blank. Builder's call on the exact typing; the goal is that the compiler, not a user, finds a missing field.

### 8. Enforcement and tests

**The rule:** a table with customizable columns builds its list query with `buildTableQuery`. No hand-written selection set for those tables.

**Tests (Vitest), each state covered:**

1. **Schema validity:** every column fragment, every base fragment, and the query built from **all** fragments and from **base only** parse and validate against `backend/schema.graphql` (`graphql`'s `validate`). Catches typos and removed fields in CI.
2. **Fragment covers its column:** for each column, run its value getter, renderer data access, client sort, client filter and export text on a row object that holds **only** base plus that column's fields, through a proxy that **throws on reading any field not selected**. This catches under-declared fragments (underfetch). An over-declared fragment (a field the column never reads) is caught by the same proxy recording reads: the test fails if a declared field is never read. Builder's call on the mechanism; the requirement is that both directions fail the test.
3. **Builder determinism:** the same set in any order gives the same text and key; duplicates collapse.
4. **Query key includes the field set:** adding a column changes the key; removing one changes the key and reuses the larger cached entry without a fetch (real `QueryClient`, `frontend/tests/helpers/queryBudget.ts`).
5. **No hand-written table query:** a test fails if `LIST_CONTENT` or `USER_TODOS` (or any query with the table's root field and paging wrapper) is defined as a static `gql` selection instead of built. The other callers of `LIST_CONTENT` (`useDiscoverLibrary`, `useOwnedContentCount`, `useOnboardingCoachLibrary`) each get their own **minimal** named fixed query, selecting only the fields that caller reads, not the table query. *(Builder-check answer for the onboarding coach: my call.)*
6. **Chooser apply-on-close (component tests, each state):**
   - ticking and unticking with the chooser open changes neither the grid nor the query key;
   - **Done** commits; **Escape**, **×** and **outside click** commit (owner's rule: "submit or picker exit");
   - committing with no change does nothing;
   - **Reset to default** inside the open chooser resets the **draft**, and closing commits it;
   - the chart switch inside the chooser is a draft too, committed with the rest.
7. **Prefetch matches the page:** the prefetch key equals the page's key for a saved layout and for the default layout.
7b. **Viewer-scoped prefetch:** with a `viewerScoped` fragment in the field set, the prefetch makes no request.
8. **Details and edit dialogs:** opening from a row shows loaded fields at once and fetches the full row; a hovered row prefetches.
9. **Insert after Add:** a list missing the created row's fields is invalidated, not given a partial row.

**Docs:**

- `.docs/QUERY_BUDGET.md`: add a "Field selection" section (the rule, the builder, tests 1, 2 and 5).
- `frontend/CLAUDE.md`: one line pointing to the builder and the rule. Fix the stale line that says column metadata lives in `grid-config.ts`'s `COLUMNS`.
- `.docs/UI_THOROUGHNESS_CHECKLIST.md` and `.claude/docs/ADDING_CONTENT_TYPE.md`: a new column declares its fragment.

### 9. Measurement (ships only if it's better)

The PR records before and after figures from a local run, signed in as the agent test user:

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:73694c34d210a54be12e8478f772efb4a8bb87890d58eb1ca4393ecc334f3abd -->

| View | Response bytes (before → after) | Time to first rows, median (before → after) | Requests on load (before → after) |
| --- | --- | --- | --- |
| Library, YouTube, default columns | 107,336 → 43,954 (−59%) | 421 → 467 ms (+10.9%; fail) | 3 → 3 |
| Library, Book, default columns | 18,539 → 17,619 (−5%) | 427 → 449 ms (+5%) | 3 → 3 |
| Library, no filter, default columns | 107,336 → 43,954 (−59%) | 430 → 441 ms (+3%) | 3 → 3 |
| Plan, default columns | 2,114 → 1,866 (−12%) | 564 → 729 ms (+29.3%; fail) | 6 → 6 |
| Library, YouTube, phone width (card list) | 107,336 → 43,954 (−59%); card-only bytes and difference pending | 404 → 436 ms (+8%) | 3 → 3 |
| Plan, phone width | 2,114 → 1,866 (−12%); card-only bytes and difference pending | 551 → 567 ms (+3%) | 6 → 6 |
| Library, add one column (chooser commit) | 0 requests before (all fields already loaded) | not timed; cells fill on the one request | 0 → 1 |

Recorded 2026-12-05, verification slot 1, agent test user. Before: `origin/main` (see the plan's baseline doc). After: five runs per view. Library YouTube and Plan exceeded the 10% limit. Exploratory nine-run medians were 438 ms and 591 ms, respectively; they do not replace the five-run acceptance results. The timing gate remains failed pending owner review. Plan's baseline runs alone ranged 525–666 ms. The YouTube and no-filter rows have the same bytes because the URL type filter reaches the first request inconsistently (a separate, older issue).

The phone measurements above use the full field set selected by the default layouts. The card-only comparison requires a separate run with fields used only by the grid excluded; the full payload cannot establish that byte difference.

<!-- /coderabbit-ai-generated:v1 -->

Expected: load bytes fall sharply in every view; adding a column costs one request where it cost none before, and that's the accepted trade.

**Method** *(builder-check answer: my call)*:
- **Baseline first.** Measure every row on `origin/main` before the first code change, and record it in the plan's first task. Only the YouTube bytes are known so far.
- **Same machine, same data, same account,** the verification servers on slot 1, signed in as the agent test user.
- **Five runs per view.** Report the median. Response bytes come from the GraphQL response. "Time to first rows" runs from navigation start until the first `.ag-row` is in the DOM.
- **Pass:** bytes lower in every default view, and median time to first rows no worse than baseline + 10%, which allows for run-to-run noise. **Fail:** any default view over that, so stop and bring it back to the owner.

## Constraints

- The `queryKey` must include every variable the query function sends (existing frontend rule), now including the field set.
- No change to the backend schema. All fragments must validate against the current `backend/schema.graphql`.
- The account-switch eviction allowlist (`frontend/CLAUDE.md`, `tests/unit/user-scoped-eviction.test.ts`): new or renamed `queryKeys` factories must be classified there.
- Dead-code standard (`CODING_STANDARDS.md`): the old static `LIST_CONTENT`/`USER_TODOS` selections are removed, not left unused.
- Related open work: **#984** (group the pickers by active type) adds another property to `LibraryColumn` and reshapes the chooser UI. This spec goes first (owner's decision). #984 builds on the generic chooser made here.

## Calls made in this spec (owner to check)

These are the author's calls, not owner decisions:

1. **Removing columns never fetches.** The new view reuses the larger cached rows (§5).
2. **Columns hidden only by screen width still count as chosen,** so resizing never fetches (§4). *Owner: kept for now, with a reservation about mobile; phone width is measured in §9, and tier-scoped field sets are the follow-up if the cost is material.*
3. **The details modal and the Plan edit dialog always fetch the full row on open,** with a hover pre-fetch (§7).
4. **A list missing a new row's fields is refetched,** not given a partial row (§7).
5. **A viewer-scoped column skips the anonymous prefetch** (§5).
6. **The other `LIST_CONTENT` callers get minimal queries of their own** (§8.5).
7. **Performance pass/fail:** median of 5 runs, no more than 10% slower to first rows, and bytes lower in every default view (§9).
8. **Plan's default columns are today's.** Item and Action stay pinned (§6).

## Left to the builder

- Exact file layout of the builder and fragments; how the root field's arguments and paging wrapper are shared.
- Hash vs joined names for `fieldSetKey`.
- Row typing approach (§7).
- Proxy mechanism for the fragment-coverage test (§8.2).
- Loading look for newly added columns' cells.
- Whether the card list's fields sit in the base or load only in card mode.
- Plan layout storage key and pinned columns.
