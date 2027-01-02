---
name: add-grid-column
description: Use when adding, changing or removing a column in the Library (Activity) AG Grid, including its sort, filter, search scope, tooltip, width or default visibility.
---

# Add or change a Library grid column

`LIBRARY_COLUMNS` in `frontend/src/lib/utils/libraryColumns/index.ts` is the single source of truth. A column is one `LibraryColumn` entry; the pickers, sort map, URL filter keys, chip labels, export lists and default visibility are derived from it. [REFERENCE.md](REFERENCE.md) has the decision detail.

## Hard rules

- **Never derive a column from YouTube API data** (views, likes, comments and the like): no computed column, sort, filter or tooltip. YouTube's API policy forbids it. Showing a returned value as it is, or formatting it (duration, date), is fine.
- **Every column declares its `data` fragment** for each field it reads beyond `LIBRARY_BASE`. The list query is built from these, so an undeclared field arrives empty.
- **Never hand-edit a derived list** (`DATA_COLUMNS`, `SORTABLE_COLUMNS`, `COL_TO_SORT`, `COL_TO_FILTER_KEY`, `COLUMN_LABELS`).
- **Colours are theme tokens** (`var(--color-*)`), never hex or rgb.
- **Migrations are written, never applied.** The database is shared.

## Steps

### 1. Place the data

Follow [Decision 1](REFERENCE.md#decision-1-does-this-need-backend-changes) and make any backend changes and the `ContentItem` change it calls for.

Done when: you can name where each value comes from, and which fields are in `LIBRARY_BASE`, which go in the column's fragment, and which the mobile card list needs (those go in the base).

### 2. Write the entry

Add a `LibraryColumn` to the matching `columns*.ts` file, or edit the existing one. Set properties per [Decision 2](REFERENCE.md#decision-2-column-properties), size it per [Decision 3](REFERENCE.md#decision-3-sizing-strategy), and reuse a formatter or renderer from [Decision 4](REFERENCE.md#decision-4-renderer-or-formatter). Set `tooltip` (or accept the default, or `false`), and `exportText` if a renderer is the cell's only source of text.

Done when: the entry has `colId`, `label`, `picker`, `grid`, `sort`, and `data` if it reads beyond the base.

### 3. Register and position it (new column)

Import it into `index.ts` and add it to both `LIBRARY_COLUMNS` and `GRID_ORDER` ([Decision 9](REFERENCE.md#decision-9-column-position)).

Done when: the colId appears once in each.

### 4. Set sort and filter

Apply [Decision 5](REFERENCE.md#decision-5-sortable) and [Decision 6](REFERENCE.md#decision-6-filterable). A sort without a server key is marked `clientOnly`. A filter has `server` or `clientOnly`. Both "Loaded" (client) and "All Items" (server) modes must behave.

Done when: every server sort and filter value exists in `backend/schema.graphql` and is handled in the repository, or the rule says `clientOnly`.

### 5. Set search scope (only if searchable)

Follow [Decision 7](REFERENCE.md#decision-7-search-scope).

Done when: the scope is in the search popover and maps to a backend `ContentSearchField`, or you recorded that the column is not searchable.

### 6. Set default visibility

Set `views` per [Decision 8](REFERENCE.md#decision-8-visibility-the-column-picker). Leave `views` out for a picker-only column. When removing a column, add its id to `RETIRED_COL_IDS`.

Done when: you can state, for each view and tier, whether the column shows, and the default sets still fit the 1212px grid.

### 7. Cover the other surfaces

Decide whether the value belongs in `LibraryCardList.svelte` and `ContentDetailsModal.svelte`, which keep their own field lists, using the same label. Walk the [UI thoroughness checklist](../../../.docs/UI_THOROUGHNESS_CHECKLIST.md).

Done when: each surface shows the value or you have a written reason it does not.

### 8. Test and verify

1. Add or update tests per [Testing](REFERENCE.md#testing), including the pinned literal lists. A data-fetching change keeps the cache contract in [QUERY_BUDGET.md](../../../.docs/QUERY_BUDGET.md); a database access change carries a query-count test.
2. In `frontend/`: `pnpm run check`, then `pnpm run test:run`, then `scripts/arch-check.sh` (files at their size ceiling must not grow).
3. If the backend changed, in `backend/`: `go build ./...`, then `gofmt -l .` (must print nothing). Before `go test ./...`, run `test -n "$DATABASE_URL"` (exit 0 means it is set): integration tests write to whatever it names, so run them only against a throwaway database (see `backend/AGENTS.md`), otherwise leave them to CI.
4. In a local session only, check the running app through the `pr-verification` skill: the four tiers, the column picker, a dark preset, and, where they apply, sort and filter chips in both data modes (All Items sends `sorts` and `filter` in the GraphQL variables) and a reload that keeps the `f.*` param. A cloud session skips this and labels a user-visible PR `needs-demo-evidence`.

Done when: every command passes and you report its output summary, plus what the browser check showed or why it was skipped.
