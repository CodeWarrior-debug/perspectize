# Column-driven field selection Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Library and Plan tables ask GraphQL only for the fields their chosen columns need, through one shared builder, and their column choosers apply on close instead of per click.

**Architecture:** Each column carries a GraphQL fragment (`ColumnFragment`). Each table has a base fragment and a fixed "shape" (operation name, variables, root call, page wrapper). `buildTableQuery(shape, fragments)` composes the query and a `fieldSetKey` (sorted fragment names), which goes into the TanStack key. A smaller field set reuses a cached larger one through `initialData`, so removing columns never fetches. The chooser holds a draft and commits on any close.

**Tech Stack:** SvelteKit 2 / Svelte 5 runes, TanStack Svelte Query, graphql-request, `graphql` (`parse`, `buildSchema`, `validate`; already a dependency, and graphql-request already bundles it), AG Grid (ag-grid-svelte5), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-05-column-driven-field-selection-design.md`. Read it before any task. Section numbers below (§n) refer to it.

## Global Constraints

- Frontend only. No change to `backend/schema.graphql` or `backend/messaging.graphql`; every fragment validates against them as they are.
- `queryKey` mirrors every variable the query function sends, **plus the field set** (`fields: fieldSetKey`). The `fields` entry is never sent as a GraphQL variable.
- `src/lib/components/library/ContentLibrary.svelte` is at its size ceiling (942 lines, `.size-ceilings.txt`). No task may leave it longer than 942 lines. New logic goes in new files beside it.
- No additions to `eslint-suppressions.json`, `.dependency-cruiser-known-violations.json` or `.size-ceilings.txt`. Components never call `useQueryClient`/`createQuery` (arch rule F1): cache access lives in `useX` hooks.
- One shell command per Bash call; never `&&`. Frontend commands run as `pnpm --dir frontend <script>` from the worktree root.
- Dead code: the static `LIST_CONTENT` and `USER_TODOS` table selections are deleted, not left unused (`CODING_STANDARDS.md`).
- A new or renamed `queryKeys` factory is classified in `frontend/tests/unit/user-scoped-eviction.test.ts`.
- A test that reads files outside `frontend/` (the schema) is added to the `exclude` list in `frontend/vitest.config.stryker.ts`.
- Comments explain the code as it stands: no issue numbers, no "used to".
- Measurement runs (Tasks 1 and 12) are read-only: no create, update or delete in the app.
- Copy fixed by this plan: chooser hint (no saved layout) **"Showing the default columns for this view. Changes apply when you close this panel."**; with a saved layout, unchanged: **"Your custom columns for this view are saved."**

## Decisions this plan makes (the spec left them to the builder)

- **Key:** `fieldSetKey` = the chosen non-base fragment names, de-duplicated, sorted, joined with `,` (`''` = base only). Readable in devtools, and a superset check needs no lookup table. No hash.
- **Card list fields sit in the base** (both tables). Card mode switches at the 860px width breakpoint, so a card-only fragment would make a resize fetch, which §4 forbids.
- **Charts add no fragment.** A chart only shows on a visible column (`columnCharts.svelte.ts:135`), so the visible columns already cover it.
- **Admin status is ignored by the field set.** Internal columns in a saved layout count for everyone. The prefetch runs before `me` is known, so this keeps prefetch and page keys equal. Those fields (id, url, timestamps, adder id) are not sensitive.
- **Row typing:** `ContentItem` and `UserTodoItem` stay as they are. The coverage proxy test (Tasks 3 and 8) plus the base-only render test catch a column reading an unselected field in CI. Making every field optional would touch about 45 column definitions and the 585-line details modal, both at or near their size ceilings, for the same guarantee. *This departs from §7's "the compiler, not a user, finds it". The test, not the compiler, finds it, still before any user does. Flag this to the owner in the PR.*
- **Loading look for added columns:** the previous rows stay on screen (`keepPreviousData`), and the Library's existing loading indicator (`list.loading`) shows until the grown set arrives.
- **Plan:** a single layout (table and list mode show the same columns), key `perspectize:planColumns:v1`. Pinned (picker `'none'`): `action`, `content`. Default: every column on. The responsive tier still hides narrow-screen columns on top of the layout.
- **Plan edit dialog:** opens from the full todo (`USER_TODO_BY_ID`, new hook `useUserTodo`); a row hover prefetches it.
- **Other `content` callers:** each gets its own fixed minimal query (spec call 6). `useFetchUserTodos` (perspective save) gets its own fixed lookup query under its own key.

## Review Focus

1. **Corrupt, missing or retired-column layouts in localStorage** (bad JSON, `percentLiked`, unknown colIds, storage blocked): the field set falls back to the view's defaults, never throws, and the prefetch key still equals the page key. Test in Task 4.
2. **Committing a grown field set while on page 3 in "All" mode:** the page and cursor stack are kept, and page 3 refetches with the new fields. It must not jump to page 1. Test in Task 4.
3. **Switching type filter between a view with a saved layout and one without, and the "Revert" toast action** (`showColumnSwitchToast` re-saves the previous layout): the field set follows the layout the grid shows after each step. Test in Task 6.
4. **Opening and closing the chooser with no change, or ticking a box and unticking it again:** no save, no `layoutVersion` bump, no fetch, and an unsaved view stays unsaved (the hint must not flip to "custom"). Test in Task 6.
5. **A Plan todo edited and saved from the dialog while the list holds a smaller field set:** the mutation result (full shape) merges into the list row without dropping fields the list selects. Reopening shows the saved values, not a stale cached detail. Test in Task 10.

---

### Task 1: Measurement tool and baseline (no product code)

**Files:**
- Create: `.claude/scripts/measure-table-payload.cjs`
- Create: `docs/superpowers/plans/2026-12-05-column-driven-field-selection-baseline.md`

**Interfaces:**
- Produces: `node .claude/scripts/measure-table-payload.cjs --base http://localhost:5173 --runs 5 --out <file.json>`, which writes one JSON record per view: `{ view, runs: [{ bytes, firstRowsMs, graphqlRequests }], median: { bytes, firstRowsMs, graphqlRequests } }`. Task 12 reuses it unchanged.

- [ ] **Step 1: Write the script.** Header comment: PURPOSE, INPUTS, PREREQUISITES (verification slot held, signed-in sv-chrome on :9222), and READ-ONLY. It attaches to Chrome on :9222 over CDP (follow `.claude/scripts/sv-cdp-verify.cjs` for attaching) and opens its **own** tab (`PUT /json/new`), closing only that tab.
  - Before the runs, it saves the values of localStorage `perspectize:activityColumns:v1` and `perspectize:planColumns:v1`, then removes them, so every view is the default layout. It restores the saved values at the end, also on error.
  - **Views:**
    - `library-youtube` = `/content-library?f.type=youtube`
    - `library-book` = `?f.type=book`
    - `library-all` = `/content-library`
    - `plan` = `/plan`
    - `library-youtube-phone` and `plan-phone`: the same pages under `Emulation.setDeviceMetricsOverride({ width: 375, height: 812, deviceScaleFactor: 3, mobile: true })`
  - **Per run:** clear the HTTP cache, navigate, then record:
    - `bytes`: the summed `encodedDataLength` of GraphQL responses whose request body's `operationName` is `ListContent` or `UserTodos`;
    - `graphqlRequests`: the count of POSTs to `/graphql` until the first rows show;
    - `firstRowsMs`: `performance.now()` when the first `.ag-row` (grid) or first card-list item exists. Read the card-list selector from `LibraryCardList.svelte`; for Plan use `[data-testid="plan-card-list"] li`.
  - Medians are over `--runs`.
- [ ] **Step 2: Take the verification slot and serve this branch,** which has no code change yet, so it is the `origin/main` baseline. Follow the `pr-verification` skill: `node .claude/agent-registry/agent-registry.mjs verify-acquire`, then `node .claude/scripts/verification-servers.mjs --backend-port 8080 --frontend-port 5173`. Check sign-in as that skill says.
- [ ] **Step 3: Run it.** `node .claude/scripts/measure-table-payload.cjs --base http://localhost:5173 --runs 5 --out /private/tmp/claude-501/s/596065703824/scratchpad/baseline.json`. Expected: 6 views, and `library-youtube` bytes in the region of 106,754.
- [ ] **Step 4: Record the medians** in the baseline file as the spec §9 table (the "before" column), with date and commit. Release the slot: `node .claude/agent-registry/agent-registry.mjs verify-release`.
- [ ] **Step 5: Commit.** `git add .claude/scripts/measure-table-payload.cjs docs/superpowers/plans/2026-12-05-column-driven-field-selection-baseline.md` then `git commit -m "chore: table payload measurement script and baseline"`.

### Task 2: Field-selection core (fragment type, builder, schema check)

**Files:**
- Create: `frontend/src/lib/queries/fieldSelection/columnFragment.ts`
- Create: `frontend/src/lib/queries/fieldSelection/buildTableQuery.ts`
- Create: `frontend/src/lib/queries/fieldSelection/index.ts` (barrel)
- Create: `frontend/tests/helpers/schemaValidation.ts`
- Test: `frontend/tests/unit/fieldSelection/buildTableQuery.test.ts`
- Modify: `frontend/vitest.config.stryker.ts` (exclude tests that use `schemaValidation`)

**Interfaces:**
- Produces:
  ```ts
  export interface ColumnFragment {
    readonly name: string;          // fragment name, e.g. 'LibCol_views'
    readonly onType: string;        // 'Content' | 'UserTodo'
    readonly text: string;          // the fragment's GraphQL source
    readonly fields: readonly string[]; // top-level field names it selects, in source order
    readonly viewerScoped: boolean;
  }
  export function columnFragment(source: string, opts?: { viewerScoped?: boolean }): ColumnFragment;
  export interface TableQueryShape {
    operationName: string;   // 'ListContent'
    variableDefs: string;    // '($first: Int, $after: String, ...)'
    rootCall: string;        // 'content(first: $first, after: $after, ...)'
    pageSelection: string;   // 'pageInfo { hasNextPage ... } totalCount'
    base: ColumnFragment;
  }
  export interface BuiltTableQuery {
    query: string;
    fieldSetKey: string;            // sorted unique non-base fragment names joined by ','; '' = base only
    fields: readonly string[];      // base fields + every fragment's fields, unique
    viewerScoped: boolean;          // any fragment (or the base) viewerScoped
  }
  export function buildTableQuery(shape: TableQueryShape, fragments: readonly ColumnFragment[]): BuiltTableQuery;
  export function fieldSetCovers(larger: string, smaller: string): boolean; // every name in `smaller` is in `larger`
  // tests/helpers/schemaValidation.ts
  export function validateAgainstSchema(document: string): readonly string[]; // [] = valid; reads backend/schema.graphql + messaging.graphql
  ```

- [ ] **Step 1: Write the failing tests** in `buildTableQuery.test.ts` with a test shape on `Content` (base `{ id name }`, fragments `A { viewCount }`, `B { tags }`):
  - `columnFragment` reads `name`, `onType` and top-level `fields` (`primaryCategory { id label }` gives `['primaryCategory']`). It throws when the source has no fragment, more than one fragment, or a fragment spread.
  - Determinism: `buildTableQuery(shape, [B, A]).query === buildTableQuery(shape, [A, B, A]).query`, and `fieldSetKey === 'A,B'`.
  - The base is never in the key: `buildTableQuery(shape, []).fieldSetKey === ''`.
  - The same key returns the identical string instance (memoised per `operationName|fieldSetKey`).
  - `fields` is `['id','name','viewCount']` for `[A]`. `viewerScoped` is true only when a fragment passed `{ viewerScoped: true }`.
  - `fieldSetCovers('A,B,C', 'A,C')` is true, `fieldSetCovers('A', 'A,B')` is false, and `fieldSetCovers('A', '')` is true.
  - `validateAgainstSchema(buildTableQuery(shape, [A, B]).query)` is `[]`. A fragment naming a non-existent field gives one error naming that field.
- [ ] **Step 2: Run** `pnpm --dir frontend exec vitest run --project unit tests/unit/fieldSelection/buildTableQuery.test.ts`. Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** the three modules.
  - Parse with `parse` from `graphql`.
  - The query text is `query ${operationName}${variableDefs} { ${rootCall} { items { ...${base.name} ...each } ${pageSelection} } }`, followed by the base text, then the fragment texts in name order.
  - `validateAgainstSchema` builds the schema once (`buildSchema` over both schema files concatenated) and returns `validate(...)` messages.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Add** `tests/unit/fieldSelection/**` to the Stryker `exclude` list, since these tests read the backend schema.
- [ ] **Step 6: Commit.** `git add frontend/src/lib/queries/fieldSelection frontend/tests/helpers/schemaValidation.ts frontend/tests/unit/fieldSelection frontend/vitest.config.stryker.ts`, then `git commit -m "feat(queries): column fragments and the table query builder"`.

### Task 3: Library column fragments and base

**Files:**
- Modify: `frontend/src/lib/utils/libraryColumns/definition.ts` (add `data?: ColumnFragment` to `LibraryColumn`)
- Modify: `columnsGeneral.ts`, `columnsMovie.ts`, `columnsBookWeb.ts`, `columnsWebLabels.ts`, `columnsInternal.ts` (a `data` fragment on each column that reads row fields)
- Create: `frontend/src/lib/utils/libraryColumns/base.ts`
- Test: `frontend/tests/unit/fieldSelection/libraryFragments.test.ts`

**Interfaces:**
- Consumes: `columnFragment`, `buildTableQuery`, `validateAgainstSchema` (Task 2).
- Produces:
  - `LIBRARY_BASE: ColumnFragment` (`fragment LibBase on Content`).
  - `LibraryColumn.data?: ColumnFragment`, named `LibCol_<colId>`.
  - `libraryFragmentsByName(): ReadonlyMap<string, ColumnFragment>`, exported from `libraryColumns/index.ts`, with the base included.
- **`LIBRARY_BASE` holds exactly** what the pinned columns, the row chrome and the card list read:
  - `id name addedByUserID url contentType displayTitle verseStartID verseEndID movie book`
  - `length lengthUnits lengthDisplay { source precision } viewCount likeCount channelTitle webPage`
  - `primaryCategory { id wikidataQid label description entityType wikipediaUrl }`

  If the coverage test shows the card list or Item cell reads something else, add it here and note why in a comment.

- [ ] **Step 1: Write the failing tests:**
  - **Schema:** every column's `data`, `LIBRARY_BASE`, and the query from **all** fragments and from **base only** have `validateAgainstSchema(...) === []`.
  - **No repeats:** no column fragment repeats a base field, and no two columns' fragments share a name.
  - **Coverage (§8.2), for every column with or without `data`:**
    - Build a recording proxy over one full fixture row per content type: YOUTUBE_VIDEO, MOVIE, BOOK, WEB_PAGE, WEBSITE, CLAIM, BIBLE_PASSAGE. Reuse the fixtures in `tests/unit/library-columns.test.ts` and `movieColumns.test.ts`, or the content-type descriptors' samples.
    - The proxy allows only `LIBRARY_BASE.fields ∪ column.data.fields` and throws on reading any other top-level field.
    - Run everything a column can read: `grid.valueGetter`, `grid.filterValueGetter`, `grid.valueFormatter` (on the getter's value), `grid.cellRenderer`, `grid.tooltipValueGetter`, `sort.client`, `filter.client`, `exportText`, and any row-reading function in `tooltip` (see `tooltipSpec.ts`).
    - Assert no throw. Assert that every field in `column.data.fields` was read for at least one fixture (catches over-declaring).
    - Granularity is top-level fields.
  - **Base-only render:** `itemColumn` and `perspectizeColumn` renderers, plus every column's valueGetter, run without throwing on a row restricted to `LIBRARY_BASE.fields`.
- [ ] **Step 2: Run** `pnpm --dir frontend exec vitest run --project unit tests/unit/fieldSelection/libraryFragments.test.ts`. Expected: FAIL.
- [ ] **Step 3: Add `LIBRARY_BASE` and the `data` fragments** column by column. Fix whatever the coverage test reports, in both directions. A column that reads only base fields gets no `data`. Example: `descriptionColumn.data = columnFragment('fragment LibCol_description on Content { description }')`.
- [ ] **Step 4: Run** the same command. Expected: PASS. Then run `pnpm --dir frontend exec vitest run --project unit tests/unit/library-columns.test.ts tests/unit/movieColumns.test.ts tests/unit/bookColumns.test.ts`. Expected: PASS (unchanged).
- [ ] **Step 5: Commit** with `git commit -m "feat(library): a GraphQL fragment per Library column"` (add the touched files first).

### Task 4: Library list built from the chosen columns

**Files:**
- Create: `frontend/src/lib/queries/content/libraryListQuery.ts` (the shape and the field set)
- Create: `frontend/src/lib/queries/fieldSelection/reuseLargerFieldSet.ts`
- Modify:
  - `frontend/src/lib/queries/content/libraryList.ts` (`libraryListRequest`)
  - `useLibraryList.svelte.ts`
  - `prefetchLibraryList.ts`
  - `frontend/src/lib/queries/keys.ts` (`content.list` filters gain `fields: string`)
  - `frontend/src/routes/content-library/+page.ts`
  - `frontend/src/routes/+page.ts` (if it builds the request itself)
  - `frontend/src/lib/queries/content/listQueries.ts` and `content/index.ts`: delete `LIST_CONTENT`
  - `ContentLibrary.svelte`: one line, the `useLibraryList` call
- Test: `frontend/tests/unit/fieldSelection/libraryListFieldSet.test.ts`, and extend `tests/unit/library-list-cache-contract.test.ts`

**Interfaces:**
- Consumes: `LIBRARY_COLUMNS`, `LIBRARY_BASE`, `buildTableQuery`, `fieldSetCovers`; `loadLayout` and `defaultColumnVisibility` (`columnLayouts.ts`, `libraryColumns/index.ts`); `columnViewFor` and `soloTypeFilter` (`grid-config.ts`); `COL_TO_FILTER_KEY`.
- Produces:
  ```ts
  // libraryListQuery.ts
  export const LIBRARY_LIST_SHAPE: TableQueryShape; // variables, root call and pageInfo/totalCount copied from today's LIST_CONTENT
  export function libraryChosenColIds(params: GridParams, layout: ColumnLayout | null): string[];
  //   layout ? its true entries (unknown/retired colIds dropped) ∪ picker-'none' columns
  //          : defaultColumnVisibility('lg', columnViewFor(params.filters.type), soloTypeFilter(params.filters.type)).visible
  //   ∪ every colId in params.sorts ∪ every colId whose filter key is in params.filters
  export function libraryListQuery(params: GridParams, layout: ColumnLayout | null): BuiltTableQuery;
  export function savedLayoutFor(params: GridParams): ColumnLayout | null; // loadLayout(columnViewFor(params.filters.type)), null when storage throws
  // libraryList.ts
  export function libraryListRequest(params: GridParams, after: string | null, layout: ColumnLayout | null):
    { queryKey; variables; query: string; fieldSetKey: string; fields: readonly string[]; viewerScoped: boolean };
  // reuseLargerFieldSet.ts — keys whose last segment is an object carrying `fields`
  export function largerCachedEntry<T>(client: QueryClient, queryKey: QueryKey): { data: T; updatedAt: number } | undefined;
  // useLibraryList.svelte.ts
  export function useLibraryList(params: () => GridParams, layoutVersion: () => number): { /* unchanged return */ };
  ```

- [ ] **Step 1: Write the failing tests:**
  - **Chosen columns:**
    - Default layout for YouTube gives the general lg set.
    - A saved layout gives its true entries plus `perspectize` and `item`.
    - A sort on `views` adds `views`, and a URL filter on a hidden column adds that column.
    - Layout entries `percentLiked` and `nope` are ignored. *(Review Focus 1)*
  - **Fallback:** with localStorage throwing or holding invalid JSON, `savedLayoutFor` returns null, and the request's key equals the default-layout key. *(Review Focus 1)*
  - **Key:** the request's `queryKey` holds `fields: fieldSetKey`; `variables` has no `fields`. Adding a column to the layout changes `hashKey(queryKey)`, and removing one changes it too.
  - **Reuse (real `QueryClient`, `tests/helpers/queryBudget.ts`):**
    - Seed the larger key with data. Mount the options for the smaller key: `fetches() === 0`, and the data equals the seeded rows.
    - Seed the smaller key, then mount the larger: `fetches() === 1`.
    - `largerCachedEntry` ignores entries whose other key fields (sort, filter, `after`) differ.
  - **Prefetch matches the page (§8.7):** `prefetchLibraryList(client, libraryListRequest(params, null, savedLayoutFor(params)))` fills the key that `useLibraryList` reads, for both a saved layout and the default. Then the mount causes 0 fetches.
  - **Viewer-scoped (§8.7b):** with a test fragment `columnFragment(..., { viewerScoped: true })` in the set, the prefetch makes no request.
  - **Page kept (Review Focus 2):** "All" mode, page 3, cursors `[null, c1, c2]`, then the layout grows. The new request has `after === c2` and the cursor stack is unchanged.
- [ ] **Step 2: Run** `pnpm --dir frontend exec vitest run --project unit tests/unit/fieldSelection/libraryListFieldSet.test.ts tests/unit/library-list-cache-contract.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `libraryListQueryOptions(request)` sends `request.query`. It adds `initialData: () => largerCachedEntry(client, request.queryKey)?.data` and `initialDataUpdatedAt: () => largerCachedEntry(...)?.updatedAt`, with the client from `useQueryClient()` inside the hook.
  - `useLibraryList` reads `layoutVersion()` and then `savedLayoutFor(params())` in a `$derived`.
  - `isViewerScoped(request)` also returns true when `request.viewerScoped`.
  - In `ContentLibrary.svelte`, change only the existing line to `const list = useLibraryList(() => view.params, () => layoutVersion);`.
  - Delete `LIST_CONTENT` and its barrel export.
- [ ] **Step 4: Run** the tests from Step 2. Expected: PASS. Then run `pnpm --dir frontend run check`. Expected: 0 errors (the three remaining `LIST_CONTENT` importers are fixed in Task 5; if Task 5 hasn't run yet, `check` shows exactly those three import errors).
- [ ] **Step 5: Commit** with `git commit -m "feat(library): build the list query from the chosen columns"`.

### Task 5: Minimal queries for the other content-list callers, and the no-hand-written rule

**Files:**
- Modify: `frontend/src/lib/queries/discover/useDiscoverLibrary.ts`, `content/useOwnedContentCount.ts`, `content/useOnboardingCoachLibrary.ts`
- Modify: `frontend/src/lib/queries/keys.ts` (`content.discoverLibrary()` under `lists()`)
- Modify: `frontend/tests/unit/user-scoped-eviction.test.ts`
- Test: `frontend/tests/unit/fieldSelection/noHandWrittenTableQuery.test.ts`

**Interfaces:**
- Produces three fixed queries, each selecting only what its caller reads:
  - `DISCOVER_LIBRARY` (`query DiscoverLibrary`): the fields the Discover "already added" check compares. Read its consumers to list them.
  - `OWNED_CONTENT_IDS` (`query OwnedContentIds`): `id addedByUserID`.
  - `ONBOARDING_COACH_CONTENT` (`query OnboardingCoachContent`): what `OnboardingCoach.svelte` reads.

  Each hook's return type narrows to its own item type.

- [ ] **Step 1: Write the failing test.** It scans `frontend/src/**/*.{ts,svelte}` source text and checks:
  - **(a)** no source contains `query ListContent` or `query UserTodos` (the table operations exist only as built text);
  - **(b)** every `gql` document whose root field is `content(` or `userTodos(` has an operation name in an explicit allowlist, each with a one-line reason: `ListComparableContent`, `ListContentPicker`, `DiscoverLibrary`, `OwnedContentIds`, `OnboardingCoachContent`, `UserTodosLookup` (Task 8), and any other that exists today. Find them with the test itself on its first run;
  - **(c)** each of those documents validates against the schema.
- [ ] **Step 2: Run** `pnpm --dir frontend exec vitest run --project unit tests/unit/fieldSelection/noHandWrittenTableQuery.test.ts`. Expected: FAIL (the three hooks import the deleted `LIST_CONTENT`; until Task 8, `USER_TODOS` also fails (a)). Mark the `UserTodos` half of (a) `it.todo` until Task 8.
- [ ] **Step 3: Implement** the three queries and hooks. Discover's key becomes `queryKeys.content.discoverLibrary()`. Classify it in `user-scoped-eviction.test.ts` as evicted, like the other content lists.
- [ ] **Step 4: Run** the test, then `pnpm --dir frontend run check`. Expected: PASS, and 0 errors.
- [ ] **Step 5: Commit** with `git commit -m "refactor(queries): minimal fixed queries for non-table content reads"`.

### Task 6: Column chooser applies on close (generic component, Library wired)

**Files:**
- Create: `frontend/src/lib/utils/columnChooserDraft.ts`
- Modify: `frontend/src/lib/components/ColumnPickerDialog.svelte` (generic, draft-based)
- Create: `frontend/src/lib/components/library/libraryColumnChooser.svelte.ts`
- Modify: `ContentLibrary.svelte` (replace the picker block at about lines 165–230 and the dialog props at about lines 861–870 with the module; the file must end shorter)
- Modify: `frontend/src/lib/components/library/columnCharts.svelte.ts` (chart flags are set on commit, not per click)
- Test: `frontend/tests/unit/columnChooserDraft.test.ts`, `frontend/tests/components/ColumnPickerDialog.test.ts` (create, or extend if it exists), `frontend/tests/unit/libraryColumnChooser.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // columnChooserDraft.ts (pure)
  export interface ChooserDraft { layout: Record<string, boolean>; charts: Record<string, boolean>; reset: boolean }
  export function startDraft(committed: Record<string, boolean>, charts: Record<string, boolean>): ChooserDraft;
  export function toggleColumn(d: ChooserDraft, colId: string, on: boolean): ChooserDraft; // clears `reset`
  export function toggleChart(d: ChooserDraft, colId: string, on: boolean): ChooserDraft;
  export function resetDraft(d: ChooserDraft, defaults: Record<string, boolean>): ChooserDraft; // layout = defaults, reset = true
  export type ChooserCommit = { layout: Record<string, boolean> | null; charts: Record<string, boolean> }; // layout null = clear the saved layout
  export function commitFrom(d: ChooserDraft, committed: Record<string, boolean>, charts: Record<string, boolean>, hadSaved: boolean): ChooserCommit | null; // null = nothing changed
  ```
  `ColumnPickerDialog` props:
  - `open` (bindable)
  - `groups: { legend: string; columns: TogglableColumn[] }[]`
  - `committed`, `defaults`, `customLayout`
  - `chartColumns?`, `chartFlags?`
  - `onCommit: (c: ChooserCommit) => void`

  The `onToggle`, `onReset` and `onChartChange` props are removed.

  `createLibraryColumnChooser(deps)` owns `layoutVersion`, `open`, `customLayout`, the dialog props and `commit(c)`:
  - **save or clear:** `saveLayout(view, c.layout)`, or `clearLayout(view)` when `c.layout` is null;
  - **apply** the layout to the grid (`applyLayout`);
  - **charts:** set the chart flags;
  - **refresh:** `layoutVersion++`.

  ContentLibrary passes `layoutVersion` to `useLibraryList`, as in Task 4.
- [ ] **Step 1: Write the failing tests.**
  - **Pure draft:**
    - toggling returns new objects and never mutates `committed`;
    - `commitFrom` returns null for no change, including a tick then untick; *(Review Focus 4)*
    - `resetDraft` then `commitFrom` gives `layout: null`, and `reset` followed by a toggle gives a full layout;
    - a chart-only change gives a commit with the committed layout and the new charts.
  - **Component (§8.6), each state:**
    - ticking with the dialog open calls nothing (`onCommit` not called) and the checkbox shows the draft;
    - **Done**, **Escape**, the **×** button and an **outside click** each close the dialog and call `onCommit` once with the draft;
    - closing with no change calls nothing;
    - **Reset to default columns** sets the draft to defaults, and closing commits `layout: null`;
    - the chart switch is a draft, committed with the rest;
    - the hint reads **"Showing the default columns for this view. Changes apply when you close this panel."** with no saved layout.
  - **Library module:**
    - a commit saves and bumps `layoutVersion` once;
    - no change, no bump;
    - the "Revert" toast path (`saveLayout(view, previous)` then `layoutVersion++`) changes `savedLayoutFor` and therefore the field set;
    - switching the type filter to a view without a saved layout gives that view's default field set. *(Review Focus 3)*
- [ ] **Step 2: Run** `pnpm --dir frontend exec vitest run --project unit tests/unit/columnChooserDraft.test.ts tests/unit/libraryColumnChooser.test.ts tests/components/ColumnPickerDialog.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Commit on every close through bits-ui `Dialog`'s `onOpenChange(false)`; Done sets `open = false`.
  - The Library passes `groups = [{ legend: 'Columns', columns: DATA_COLUMNS }, ...(isAdmin ? [{ legend: 'Internal', columns: INTERNAL_COLUMNS }] : [])]` (#984 later regroups this).
  - Move `currentVisibility`, `handleColumnToggle`, `handleColumnsReset`, `applyLayout`, `showColumnSwitchToast`, `pickerVisibility` and `customLayout` out of ContentLibrary into the module.
- [ ] **Step 4: Run** the tests from Step 2 and `pnpm --dir frontend exec vitest run --project unit tests/unit/columnLayouts.test.ts tests/unit/columnChartSettings.test.ts`. Then run `wc -l frontend/src/lib/components/library/ContentLibrary.svelte` and `bash frontend/scripts/arch-check.sh`. Expected: PASS, fewer than 942 lines, and arch-check clean.
- [ ] **Step 5: Commit** with `git commit -m "feat(columns): chooser applies on close; one generic chooser component"`.

### Task 7: Library rows outside the list (details modal, hover prefetch, inserts)

**Files:**
- Modify: `frontend/src/lib/queries/content/useContentDetails.ts` (export `contentDetailsOptions(id)`, add `usePrefetchContentDetails()`)
- Create: `frontend/src/lib/utils/rowHoverPrefetch.ts`
- Modify: `ContentLibrary.svelte` (details source, and `onCellMouseOver`/`onCellMouseOut` in the grid options; stays under 942 lines)
- Modify: `frontend/src/lib/components/library/LibraryCardList.svelte` (pointer-enter prefetch, if the card list opens details)
- Modify: `frontend/src/lib/queries/content/contentCreatedEviction.ts`
- Test: `frontend/tests/unit/useContentDetails-cache.test.ts` (extend), `frontend/tests/unit/rowHoverPrefetch.test.ts`, `frontend/tests/unit/content-created-eviction.test.ts` (extend)

**Interfaces:**
- Consumes: `libraryFragmentsByName()` (Task 3); the list key's `fields` (Task 4).
- Produces:
  - `usePrefetchContentDetails(): (contentId: string) => void`;
  - `createRowHoverPrefetch(prefetch: (id: string) => void, delayMs = 300): { over(id: string): void; out(): void }`, which fires once per id after `delayMs` of continuous hover and cancels on `out`;
  - `listFieldsForKey(queryKey): readonly string[]`, the base plus the fragments named in the key's `fields`, in `contentCreatedEviction.ts`.
- [ ] **Step 1: Write the failing tests.**
  - **Details:** with a list row loaded, opening details fetches `GET_CONTENT_DETAILS` once (real client, `fetches() === 1`), and the modal content is the list row until the fetch resolves, then the full row.
  - **Hover prefetch:**
    - hover past 300ms prefetches once;
    - hover under 300ms (out first) prefetches nothing;
    - a second hover on the same row inside the 60s `staleTime` makes 0 calls.
  - **Insert:**
    - a library list whose fields are covered by the created row's keys gets the row prepended (as today);
    - a list whose field set needs a field the created row lacks is invalidated, with no partial row inserted;
    - non-library lists are unchanged (as today).
  - **Update source data:** the existing `update-source-data-eviction.test.ts` still passes. A merged row keeps the fields its list selects; there is no code change.
- [ ] **Step 2: Run** `pnpm --dir frontend exec vitest run --project unit tests/unit/useContentDetails-cache.test.ts tests/unit/rowHoverPrefetch.test.ts tests/unit/content-created-eviction.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - In ContentLibrary, `useContentDetails(() => detailsModalContentId)` runs whenever an id is set (drop the `enabled` row check), and `detailsModalContent = detailsFallbackQuery.data?.contentByID ?? detailsModalRow ?? null`.
  - Wire `createRowHoverPrefetch(usePrefetchContentDetails())` to the grid's `onCellMouseOver`/`onCellMouseOut` (row `data.id`).
- [ ] **Step 4: Run** the tests from Step 2 and `wc -l frontend/src/lib/components/library/ContentLibrary.svelte`. Expected: PASS, at most 942 lines.
- [ ] **Step 5: Commit** with `git commit -m "feat(library): details fetch the full row; hover prefetch; inserts respect the field set"`.

### Task 8: Plan list built from the chosen columns

**Files:**
- Modify: `frontend/src/lib/utils/plan-grid-config.ts`:
  - add `picker: 'data' | 'none'` and `data?: ColumnFragment` to `PlanColumnMeta`;
  - fill them in for every column;
  - export `planChosenColIds(layout)`.
- Create: `frontend/src/lib/queries/userTodos/planListQuery.ts` (`PLAN_LIST_SHAPE`, `PLAN_BASE`, `planListQuery(layout)`)
- Create: `frontend/src/lib/utils/planColumnLayouts.ts`
- Modify:
  - `frontend/src/lib/queries/userTodos/useUserTodos.ts` (`userTodosOptions(variables, built)`, `useUserTodos(args, layoutVersion)`);
  - `sortOnlyPlaceholder`: compare `filter` only, ignoring `fields`;
  - `useFetchUserTodos.ts`: its own `USER_TODOS_LOOKUP` query (`query UserTodosLookup`, full `UserTodoFields`) under a new key `queryKeys.userTodos.lookup(args)`, a child of `userTodos.lists()` so list invalidations still evict it;
  - `userTodos/index.ts`: delete `USER_TODOS`, keep `USER_TODO_FIELDS` for by-id, mutations and lookup.
- Modify: `keys.ts` (`userTodos.list` takes `UserTodosArgs & { fields: string }`, plus `userTodos.lookup`), and `user-scoped-eviction.test.ts`
- Test: `frontend/tests/unit/fieldSelection/planFragments.test.ts`, `frontend/tests/unit/hooks-userTodos-cache.test.ts` (extend), `frontend/tests/unit/planColumnLayouts.test.ts`

**Interfaces:**
- Consumes: Task 2's builder and `largerCachedEntry` (Task 4).
- Produces:
  - **`PLAN_BASE`** (`fragment PlanBase on UserTodo`), which holds what the pinned columns, `type`, `addPerspective`, drag and the card list read:
    - `id name listPosition status percentComplete list { id name }`
    - `content { id name url contentType displayTitle verseStartID verseEndID movie book }`
    - `action { id key label description typicalSequence isPreset }` (inlined; no spreads in column fragments)
  - **Fragments** `PlanCol_priority`, `PlanCol_startDate`, `PlanCol_endDate`, `PlanCol_dueDate`, `PlanCol_privacy`, `PlanCol_comments`. Fields no column reads (`user`, `createdAt`, `updatedAt`) leave the list query; the coverage test confirms nothing reads them.
  - **`planColumnLayouts.ts`:**
    - `PLAN_COLUMN_LAYOUT_KEY = 'perspectize:planColumns:v1'`
    - `loadPlanLayout(): ColumnLayout | null` (corrupt or blocked storage gives null)
    - `savePlanLayout(l: ColumnLayout)`, `clearPlanLayout()`
    - `defaultPlanLayout(): ColumnLayout`, with every `picker: 'data'` column true
  - `planChosenColIds(layout: ColumnLayout | null): PlanColId[]`, which returns the pinned columns plus the layout's true entries (or the defaults).
- [ ] **Step 1: Write the failing tests,** the Plan versions of Tasks 3 and 4:
  - **Schema:** every fragment, the base, and the all and base-only queries validate.
  - **Coverage proxy:** over `buildPlanColumnDefs(false)` valueGetters, valueFormatters, cellRenderers and tooltipValueGetters, plus the card-list helpers (`planContentLabel`, `planTypeLabel`, `planStatusLabel`, `planPercentLabel`, `planListLabel`, `addPerspectiveDisabledReason`) on base-only rows. Fixture todos with content of several types and without content (free-text name).
  - **Key:** the key holds `fields`, and the variables don't.
  - **Reuse:** a smaller set reuses a larger cached entry with 0 fetches; a larger set fetches once.
  - **Placeholder:** `sortOnlyPlaceholder` still keeps the previous page on a sort change and not on a filter change.
  - **Perspective-save lookup:** it uses `userTodos.lookup` and the full shape; invalidating `userTodos.lists()` evicts it.
- [ ] **Step 2: Run** `pnpm --dir frontend exec vitest run --project unit tests/unit/fieldSelection/planFragments.test.ts tests/unit/hooks-userTodos-cache.test.ts tests/unit/planColumnLayouts.test.ts tests/unit/plan-grid-config.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `PlanBoard.svelte` passes a `layoutVersion` getter (state added in Task 9; use `() => 0` until then). Switch Task 5's `it.todo` for `UserTodos` to a real assertion.
- [ ] **Step 4: Run** the tests from Step 2, plus `tests/unit/fieldSelection/noHandWrittenTableQuery.test.ts`, then `pnpm --dir frontend run check`. Expected: PASS, and 0 errors.
- [ ] **Step 5: Commit** with `git commit -m "feat(plan): build the todo list query from the chosen columns"`.

### Task 9: Plan column chooser

**Files:**
- Create: `frontend/src/lib/components/plan/planColumnChooser.svelte.ts` (mirrors the Library module: `layoutVersion`, `open`, `committed`, `defaults`, `customLayout`, `commit`)
- Modify: `frontend/src/lib/components/plan/PlanBoard.svelte` (Columns button, `ColumnPickerDialog`, `layoutVersion` into `useUserTodos`, `chosen` into `PlanTable`)
- Modify: `frontend/src/lib/components/plan/PlanTable.svelte` (new prop `chosen: readonly PlanColId[]`; visibility = `planColumnsForTier(tier) ∩ chosen`)
- Test: `frontend/tests/unit/planColumnChooser.test.ts`, and extend PlanTable/PlanBoard component tests where they exist

**Interfaces:**
- Consumes: `ColumnPickerDialog` and `ChooserCommit` (Task 6); `planColumnLayouts.ts` and `planChosenColIds` (Task 8).
- Produces: a Columns button labelled **"Columns"**, beside the existing Plan toolbar actions. `groups = [{ legend: 'Columns', columns: PLAN_COLUMNS.filter(c => c.picker === 'data') }]`, with no chart columns.
- [ ] **Step 1: Write the failing tests:**
  - **Commit:** saves, bumps `layoutVersion` once, and changes `planChosenColIds`; no change means no save and no bump. Reset then close clears the saved layout.
  - **`PlanTable` visibility:** at tier `lg` with `chosen` lacking `comments`, `comments` is hidden. At tier `xs`, a chosen `comments` stays hidden (the tier wins). `action` and `content` are always shown.
  - **Dialog:** the Plan chooser lists no `action` or `content` checkbox.
- [ ] **Step 2: Run** `pnpm --dir frontend exec vitest run --project unit tests/unit/planColumnChooser.test.ts` (plus the extended component tests). Expected: FAIL.
- [ ] **Step 3: Implement.** The visibility `$effect` in `PlanTable` reads `chosen` alongside `tier`.
- [ ] **Step 4: Run** the tests from Step 2. Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(plan): column chooser for the Plan table"`.

### Task 10: Plan edit dialog opens from the full todo

**Files:**
- Create: `frontend/src/lib/queries/userTodos/useUserTodo.ts` (`useUserTodo(id: () => string | null)`, `usePrefetchUserTodo(): (id: string) => void`; key `queryKeys.userTodos.detail(id)`, `staleTime: USER_TODO_STALE_TIME_MS`, query `USER_TODO_BY_ID`)
- Modify: `PlanBoard.svelte`:
  - `openEdit` stores the id and the focus field;
  - `TodoDialog` mounts with `todo = useUserTodo(...).data?.userTodoByID` once it has loaded (until then the dialog area shows nothing; hover prefetch makes this rare);
  - create mode is unchanged.
- Modify: `PlanTable.svelte` (grid `onCellMouseOver`/`onCellMouseOut` and card `onpointerenter`/`onpointerleave`, through `createRowHoverPrefetch` from Task 7; new prop `onHoverTodo?: (id: string | null) => void`)
- Modify: `frontend/src/lib/queries/userTodos/useUpdateUserTodo.ts` (and the other todo mutations, if needed): the mutation result is written to `userTodos.detail(id)` and merged (spread over the old row, never replacing it) into list rows.
- Test: extend `frontend/tests/unit/hooks-userTodos-cache.test.ts`, plus a PlanBoard component test if one exists

**Interfaces:**
- Consumes: `createRowHoverPrefetch` (Task 7), `USER_TODO_BY_ID` (existing).
- [ ] **Step 1: Write the failing tests:**
  - opening edit on a row fetches `USER_TODO_BY_ID` once, and the dialog receives the full todo (with `comments`) even when the list's field set has no `comments`;
  - a hover past 300ms prefetches; opening afterwards makes 0 calls;
  - *(Review Focus 5)* after `updateUserTodo` succeeds with a list cached on a smaller field set, the list row keeps every field it had and gets the new values, and `userTodos.detail(id)` holds the mutation result, so reopening shows the saved values with 0 calls.
- [ ] **Step 2: Run** `pnpm --dir frontend exec vitest run --project unit tests/unit/hooks-userTodos-cache.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the test from Step 2. Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(plan): edit dialog loads the full todo; hover prefetch"`.

### Task 11: Docs

**Files:**
- Modify: `.docs/QUERY_BUDGET.md`: new "Field selection" section. It covers:
  - the rule: customizable tables build their list query with `buildTableQuery`;
  - the fragment-per-column contract;
  - where the tests live (`tests/unit/fieldSelection/`);
  - the minimal-query allowlist and how to add to it.
- Modify: `frontend/CLAUDE.md`:
  - one line under "TanStack Query + GraphQL" pointing to `lib/queries/fieldSelection` and the rule;
  - replace the stale "Column metadata lives in one place: `grid-config.ts`'s `COLUMNS`" paragraph with `LIBRARY_COLUMNS` (`libraryColumns/index.ts`), noting that each column declares its `data` fragment;
  - update the first-load bullet that names `LIST_CONTENT` (the prefetch now builds the field set from the saved layout, and a `viewerScoped` fragment skips it).
- Modify: `.docs/UI_THOROUGHNESS_CHECKLIST.md` and `.claude/docs/ADDING_CONTENT_TYPE.md` (and `.claude/docs/ADDING_AG_GRID_COLUMN.md` if it lists column steps): a new column declares its `data` fragment, and the coverage test must pass.
- Modify: the spec's **Status** line, to "approved; implemented by plan 2026-12-05-column-driven-field-selection".

- [ ] **Step 1: Make the edits,** then run `grep -rn "LIST_CONTENT\b\|USER_TODOS\b\|grid-config.ts's .COLUMNS" frontend/src frontend/CLAUDE.md .docs .claude/docs`. Expected: no hits other than history-free mentions you intend.
- [ ] **Step 2: Commit** with `git commit -m "docs: field selection rule and column fragment contract"`.

### Task 12: Measure, verify, open the PR

- [ ] **Step 1: Full checks,** one command per call:
  - `pnpm --dir frontend run check`, expecting 0 errors;
  - `pnpm --dir frontend run test:run`, expecting all to pass;
  - `bash frontend/scripts/arch-check.sh`, expecting it to be clean;
  - `pnpm --dir frontend run build`, then `node frontend/scripts/check-first-load.mjs`, expecting a pass.

  Report the summaries.
- [ ] **Step 2: Take the verification slot and serve this branch** (as in Task 1, Step 2). Then rerun the measurement script with `--out .../after.json`. Fill the spec §9 table with the medians before and after, including the phone rows.
  - Measure "Library, add one column (chooser commit)" by hand: open the chooser, tick Description, close, and time until its cells fill.
- [ ] **Step 3: Apply the pass rule.** Bytes must be lower in every default view, and the median time to first rows no worse than baseline + 10%. **If any default view fails, stop. Report the table to the owner and do not open the PR.** Also report what the hidden columns cost at phone width. That is the owner's mobile reservation (§4), and it decides whether the tier-scoped follow-up is needed.
- [ ] **Step 4: Browser check of each chooser state** on Library and Plan, read-only (no create, update or delete): draft ticks don't change the grid; Done, Escape, × and outside click commit; Reset then close; the details modal opens and fills; Plan edit opens. Record a clip per the `video-capture` rule, release the slot, and upload the evidence per the pre-authorised PR-evidence rule.
- [ ] **Step 5: Push and open the PR** with `gh api`, using the feature PR template.
  - **The body contains:** the §9 before/after table, the mobile cost finding, and the typing decision flagged for the owner (see "Decisions this plan makes").
  - **Labels:** per `.docs/PR_WORKFLOW.md`.
  - **Afterwards:** run `bash .claude/scripts/release-slot.sh 1`, then `/revise-claude-md`.
