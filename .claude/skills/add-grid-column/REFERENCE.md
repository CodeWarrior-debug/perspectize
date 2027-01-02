# Library grid columns: reference

Decision detail for the [add-grid-column skill](SKILL.md), which holds the ordered steps. The [UI thoroughness checklist](../../../.docs/UI_THOROUGHNESS_CHECKLIST.md) covers every surface a column can touch, not only the grid.

`LIBRARY_COLUMNS` (`frontend/src/lib/utils/libraryColumns/index.ts`) is the single source of truth: one `LibraryColumn` entry per column, in the `columns*.ts` files beside it. The column picker, sort picker, server sort map, client sort and filter, URL filter keys, filter-chip labels, export lists and default visibility are all derived from those entries. The type is documented field by field in `libraryColumns/definition.ts`.

## Key files

Paths are under `frontend/src/lib/` unless they start with `frontend/` or `backend/`.

| File | Purpose |
|------|---------|
| `utils/libraryColumns/definition.ts` | `LibraryColumn`, `SortRule`, `FilterRule`, `ViewTiers` |
| `utils/libraryColumns/index.ts` | `LIBRARY_COLUMNS` (picker order), `GRID_ORDER` (grid and export order), every derived list and map, `defaultColumnVisibility` |
| `utils/libraryColumns/columnsGeneral.ts`, `columnsMovie.ts`, `columnsBookWeb.ts`, `columnsWebLabels.ts`, `columnsInternal.ts` | The entries: general and claim; Movie; Book and Webpage; Webpage labels; timestamps and ids |
| `utils/libraryColumns/base.ts` | `LIBRARY_BASE`: fields every row is fetched with |
| `utils/libraryColumns/tooltips.ts` | Hover popover specs (`TIP`) |
| `utils/libraryColumns/filterCodec.ts` | URL filter value syntax, `ContentFilterInput`, `numberRangeFields` / `dateRangeFields` / `textField` |
| `utils/libraryColumns/clientRows.ts` | `compareContentBySorts`, `filterContentRows` (Loaded mode and the card list) |
| `utils/formatting.ts`, `bookFormatting.ts`, `webPage.ts` | Cell renderers, value formatters, value getters |
| `utils/grid-config.ts` | Comparators, `ResponsiveTier`, `ColumnView`, `columnViewFor`, `setFilterValueLabel` |
| `utils/gridUrlState.ts` | URL (de)serialization, `sortsToGraphQL`, `urlParamsToGraphQLFilter`, search scopes |
| `utils/columnLayouts.ts` | `defaultLayout` and saved per-view layouts |
| `components/library/columns.ts` | `buildLibraryColumnDefs`: turns entries into ColDefs |
| `components/library/ContentLibrary.svelte` | Applies the default or saved layout on tier and view changes; click and hover handlers |
| `components/library/libraryColumnChooser.svelte.ts` | Feeds `ColumnPickerDialog.svelte` |
| `components/library/LibraryCardList.svelte` | Mobile card view, with its own hand-written field list |
| `components/ContentDetailsModal.svelte` | Details modal, with its own hand-written field list |
| `queries/content/index.ts` | GraphQL documents and the `ContentItem` interface |
| `backend/schema.graphql` | Fields, `ContentSortBy`, `ContentFilter`, `ContentSearchField` |
| `backend/internal/core/domain/content.go`, `pagination.go` | Domain model and search fields; sort enum and filter struct |
| `backend/internal/adapters/graphql/resolvers/helpers.go`, `helpers_youtube.go` | `domainToModel`, `applyYouTubeFields`: how GraphQL fields are filled |
| `backend/internal/adapters/repositories/postgres/helpers.go`, `content_filter.go` | Sort rules; filter predicates |
| `backend/migrations/` | New persisted columns |

**Size ceilings:** files listed in `frontend/.size-ceilings.txt` or `backend/.size-ceilings.txt` must not grow. They include `formatting.ts`, `ContentLibrary.svelte`, `ContentDetailsModal.svelte`, resolvers `helpers.go`, `gorm_mappers.go` and `gorm_content_repository.go`. Where a step below touches one, put the new code in a file beside it and call it from there.

## Decision 1: does this need backend changes?

This decides whether the work is frontend-only or full-stack.

```
Is the value already on ContentItem?
├── YES → Is its field in LIBRARY_BASE (libraryColumns/base.ts)?
│   ├── YES → FRONTEND-ONLY, no `data` fragment. This covers anything inside the
│   │         `movie`, `book` and `webPage` payloads.
│   └── NO  → FRONTEND-ONLY, declare the field in the column's `data` fragment
│
└── NO → Where does the data live?
    ├── COMPUTED from existing fields (e.g. vsBudget from revenue / budget)
    │   → FRONTEND-ONLY with a valueGetter. Never from YouTube API data.
    │     See Decision 5 if it must also sort server-side.
    │
    ├── Already STORED in the `response` JSONB, just not exposed
    │   → BACKEND, no migration:
    │     1. Add the field to type Content in schema.graphql
    │     2. Run make graphql-gen
    │     3. Fill it in domainToModel / applyYouTubeFields (resolvers)
    │     4. Add it to ContentItem, and declare it in the column's `data` fragment
    │
    ├── NEEDS a new database column
    │   → BACKEND, full stack:
    │     1. Write the migration (never apply it, see backend/AGENTS.md)
    │     2. domain.Content, the GORM ContentModel, gorm_mappers.go
    │     3. schema.graphql, make graphql-gen, domainToModel
    │     4. ContentItem, and the column's `data` fragment
    │
    └── NOT SURE
        → Check backend/migrations/000001_create_content.up.sql and later
          migrations for DB columns, then the stored response JSONB. YouTube
          rows use paths such as:
          response->'items'->0->'statistics'->>'viewCount'   (also likeCount)
          response->'items'->0->'snippet'->>'publishedAt'    (also channelTitle, description)
          response->'items'->0->'snippet'->'tags'
```

A `webPage` value is visible to the grid only if `webPageGridPayload` (`resolvers/helpers_webpage.go`) copies its key; `movie` and `book` pass the whole stored map.

A field the mobile card list shows belongs in `LIBRARY_BASE`, not in a column fragment: card mode switches at a width breakpoint, and a resize must never fetch. A field that resolves per viewer needs `columnFragment(source, { viewerScoped: true })`. See [QUERY_BUDGET.md → Field selection](../../../.docs/QUERY_BUDGET.md#field-selection).

## Decision 2: column properties

| Property | Meaning |
|----------|---------|
| `colId` | Unique lowercase camelCase id |
| `label` | Header text, and the label everywhere else (see "One label everywhere") |
| `picker` | `'data'` (everyone), `'admin'` (admins only), `'none'` (never offered) |
| `grid` | ColDef props except `colId` and `headerName`: `field` or `valueGetter`, sizing, `filter`, renderer, `headerTooltip` |
| `tooltip` | Cell hover popover. Omit for the default (displayed text, copy of the raw value); `false` opts out; `{ text, copyValue, emptyText }` overrides; `{ mode: 'multi', items, itemCopyValues, emptyText }` for chip lists. Add the spec to `TIP` |
| `sort` | A `SortRule`, or `false` (Decision 5) |
| `filter` | A `FilterRule` (Decision 6) |
| `numeric` | Right-aligned cells and header |
| `chart` | Views whose Loaded-mode header offers a chart button, e.g. `['movie']` |
| `data` | Fields read beyond `LIBRARY_BASE`, as `columnFragment('fragment LibCol_<colId> on Content { … }')` (Decision 1) |
| `exportText` | Export text for a renderer-only column, whose cell has no value to read |
| `exported` | `false` leaves the column out of CSV and copy exports |
| `spreadsheetFormatted` | Spreadsheet export keeps the formatted text rather than the raw number |

## Decision 3: sizing strategy

| Option | When to use | Example |
|--------|-------------|---------|
| `width` | Fixed-width data | `perspectize` |
| `flex` | Shares the available space | `item` (`flex: 2`) |
| `minWidth` | Raises the floor, for cell content | `publishDate` |
| `maxWidth` | Caps a flex column; keep it at or above the floor | `views` |

The Library page is capped at `max-w-screen-xl`, leaving a 1212px grid. Every column's floor is `headerMinWidth` (`utils/grid-header-width.ts`: the measured label plus padding, sort arrow and funnel); an explicit `minWidth` can only raise it. A column in a default set counts against the 1212px budget, which `library-columns.test.ts` checks ("the default sets fit the 1212px grid") for the general and claim sets at `lg`, Movie at `lg`, and Book at `md` and `lg`. The Webpage set is not checked: sum it yourself. See the "Column minimum widths" gotcha in [frontend/docs/AG_GRID.md](../../../frontend/docs/AG_GRID.md).

## Decision 4: renderer or formatter?

| Need | Solution | Existing to reuse |
|------|----------|-------------------|
| Plain text or number | None | |
| Number formatting (1.2K) | `valueFormatter` | `formatCount` |
| Date formatting | `valueFormatter` | `dateValueFormatter`, `formatPublishDate`, `formatClaimDate` |
| Array to string | `valueFormatter` | `formatTags` |
| Truncated text | `valueFormatter` | `truncateDescription` |
| Computed from several fields | `valueGetter` | `durationValueGetter`, `vsBudgetValueGetter` |
| Rich HTML (images, links, icons) | `cellRenderer` returning an `HTMLElement` | `typeCellRenderer`, `categoryCellRenderer`, `channelCellRenderer`, `libraryItemCellRenderer` |

A renderer that sets `style.color` or `style.cssText` must use `var(--color-*)`, never hex (the "Grid colours come from theme tokens" gotcha in [frontend/docs/AG_GRID.md](../../../frontend/docs/AG_GRID.md)). `grid-theme.ts` is unit-tested to contain no raw colours, but renderer inline styles are not covered by that test, so check them against a dark preset.

A new formatter, value getter or renderer goes in the type's formatting module or a new file beside it (as `utils/channelCellRenderer.ts` does), with tests. `formatting.ts` has a size ceiling: see below.

## Decision 5: sortable?

Client-side sorting ("Loaded" mode, the default, and the mobile card list) comes first; server sorting ("All Items" mode) is optional.

| Case | `sort` value |
|------|--------------|
| Not sortable | `false` |
| Client only | `{ client: (row) => value, clientOnly: true }`: the column is disabled in All Items mode |
| Client and server | `{ server: 'BACKEND_ENUM', client: (row) => value }` |
| Header click only, not offered in the sort picker | add `pickable: false` |

Add a `grid.comparator` when the grid value does not compare directly: `unknownLastComparator`, `labelComparator`, `releasedComparator`, `ratedComparator` and `durationComparator` (`grid-config.ts`) cover the common cases. `compareContentBySorts` puts unknowns last in both directions. A sort with `client` but neither `server` nor `clientOnly` is still offered in All Items mode, where it does nothing.

For a server sort:

1. Add a value to `enum ContentSortBy` in `schema.graphql`, and the matching constant in `domain/pagination.go`; run `make graphql-gen`.
2. Add a case to `contentSortRule()` in `repositories/postgres/helpers.go`. For a JSONB or computed value the SQL expression goes here (see the `VS_BUDGET` case for a division that can be zero or NULL).
3. A computed expression also needs an entry in `computedSortColumns` and a matching read-only pointer field on `ContentModel` (`gorm_models.go`), or the paginator cannot build the next-page cursor.
4. Set `sort.server` on the column entry. `COL_TO_SORT` is derived from it.

## Decision 6: filterable?

1. Set `grid.filter`: `agTextColumnFilter`, `agNumberColumnFilter` or `agDateColumnFilter`, plus a `filterValueGetter` when the displayed value is not the matched value. AG Grid Community has no Set Filter: a small fixed set uses a checkbox list (`utils/contentTypeFilter.ts`: subclass `CheckboxSetFilter`, as `ContentTypeFilter` does; it emits `{ filterType: 'set', values }`), with `kind: 'set'`. Filter chips label set values through `setFilterValueLabel` (`grid-config.ts`), which knows certifications and content types; any other value shows raw unless you add a branch.
2. Set `filter` on the column entry: `key` (the URL `f.<key>=` param), `kind` (`'text' | 'number' | 'date' | 'set'`), `client` (row value matched client-side), and `day: true` for a date range whose URL keeps the day.
3. Server side, give either `server` (turns the URL value into `ContentFilter` fields, usually through `numberRangeFields`, `dateRangeFields` or `textField`) or `clientOnly: true`. A test rejects a filter with neither.
4. A new server filter field needs: `input ContentFilter` in `schema.graphql`, `make graphql-gen`, `domain.ContentFilter` (`pagination.go`), `modelToContentFilter` (resolvers), a predicate reached from `applyContentFilter` (`content_filter.go`), and `ContentFilterInput` in `filterCodec.ts`.

Free-text search (`q` / `qFields`) and column filters (`f.*`) are separate mechanisms. Never route a column filter through `search`: it overwrites the search box's value and field scope.

## Decision 7: search scope?

Only when the column's text should match from the page-level search box:

1. The backend needs a `ContentSearchField` value (`schema.graphql`, `domain/content.go`) and its SQL in `contentSearchColumns` (`gorm_content_repository.go`).
2. Frontend: `SearchScopeKey`, `ALL_SEARCH_SCOPES` (or `MOVIE_SEARCH_SCOPES` for a Movie-only scope) and `SCOPE_TO_GQL_FIELD` in `gridUrlState.ts`; `ContentFilterInput.searchFields` in `filterCodec.ts`.
3. A label in `SCOPE_LABELS` in `frontend/src/routes/content-library/+page.svelte`.

## Decision 8: visibility (the column picker)

`picker` decides whether the column is offered; `views` decides where it shows by default.

- `views: { general: 'md' }` shows the column in that view from that tier up. Views: `general`, `movie`, `book`, `webpage`, `claim`. Tiers: `xs` (<445px), `sm` (445–639px), `md` (640–899px), `lg` (900px and up).
- A view left out never shows it by default. No `views` at all makes the column picker-only.
- `soloHidden`: hidden when the type filter names exactly one type (Type).
- `unmanaged`: the default layout never forces the column off (pinned columns, the admin id and URL columns, `updatedAt`).
- `initialHide`: the pre-`gridReady` `hide` flag, set only where it must differ from the derived value (hidden unless the general `lg` set shows it).

`defaultColumnVisibility` derives the layout from these, and `ContentLibrary.svelte` applies it, with any saved layout (`columnLayouts.ts`) over it, on tier change, view change and grid remount. A column change needs no edit there. Removing a column: add its id to `RETIRED_COL_IDS` so saved links and layouts drop it.

## Decision 9: column position

Two orders, both in `libraryColumns/index.ts`: `LIBRARY_COLUMNS` is the column-picker order, `GRID_ORDER` is the left-to-right grid and export order. A column must be in both, or the module throws on load.

## One label everywhere

`label` feeds the grid header, column picker, sort picker and filter chips (`COLUMN_LABELS`). `ContentDetailsModal.svelte` and `LibraryCardList.svelte` write their own field text: use the same string there.

## Example: client-only sort, server filter

`pagesColumn` in `columnsBookWeb.ts`. It reads the `book` payload, which is in `LIBRARY_BASE`, so it has no `data` fragment:

```typescript
export const pagesColumn: LibraryColumn = {
	colId: 'pages',
	label: 'Pages',
	picker: 'data',
	sort: { clientOnly: true, client: (row) => pagesValueGetter({ data: row }) },
	filter: {
		key: 'pages',
		kind: 'number',
		client: (row) => pagesValueGetter({ data: row }),
		server: numberRangeFields('minPages', 'maxPages'),
	},
	numeric: true,
	chart: ['book'],
	views: { book: 'md' },
	grid: {
		flex: 0.6,
		minWidth: 70,
		maxWidth: 120,
		filter: 'agNumberColumnFilter',
		valueGetter: pagesValueGetter,
		comparator: unknownLastComparator,
		valueFormatter: (params) => (params.value == null ? EMPTY_VALUE : String(params.value)),
		headerTooltip: 'Median page count across editions',
	},
};
```

## Testing

Tests are in `frontend/tests/unit/` unless shown otherwise. Several pin literal lists, so a deliberate change updates them.

| Test | Covers, and what to update |
|------|----------------------------|
| `library-columns.test.ts` | Derived lists and ColDefs. Pins the grid order, default order per view, client-only filters, renderer-only and spreadsheet-formatted ids, the 1212px width budget |
| `exportTable.test.ts` | Export text; pins the renderer-only ids |
| `fieldSelection/libraryFragments.test.ts` | Each column reads exactly base plus its `data` fragment. A new row field also goes in `TODAY_ROW_FIELDS` and the `FIXTURES` rows |
| `fieldSelection/libraryListFieldSet.test.ts` | Which columns count toward the list query's field set |
| `movieColumns.test.ts`, `bookColumns.test.ts`, `webpageColumns.test.ts` | Per-view default sets and values |
| `formatting.test.ts` | New formatters, value getters, renderers: normal, null and edge values; textContent of returned elements |
| `grid-config.test.ts` | Comparators and other `grid-config.ts` helpers |
| `gridUrlState.test.ts` | URL serialization, search scopes, GraphQL filter conversion |
| `frontend/tests/components/ContentLibrary.test.ts` | New props or state logic (jsdom does not render AG Grid) |

Backend: `repositories/postgres/helpers_test.go` (`TestBuildContentSortRules`, and `TestBuildContentSortRulesMulti` if the sort composes), `computed_cursor_test.go` for a computed sort, `backend/test/domain/content_test.go` for a new domain field (exists, handles zero and nil), `backend/test/resolvers/content_resolver_test.go` for a new sort or filter.
