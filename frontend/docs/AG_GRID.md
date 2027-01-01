# AG Grid Svelte 5 Setup

The `ag-grid-svelte5` wrapper bundles AG Grid v32.x internally. **Do NOT install `ag-grid-community` separately** — it causes version conflicts.

## Installation

```bash
# Pinned to 32.2.x — latest 32.x is 32.3.9 (check before upgrading)
pnpm add ag-grid-svelte5 @ag-grid-community/core@32.2.1 @ag-grid-community/client-side-row-model@32.2.1 @ag-grid-community/theming@32.2.0
```

## Usage

```svelte
<script lang="ts">
  import AgGridSvelte5Component from 'ag-grid-svelte5';
  import { ClientSideRowModelModule } from '@ag-grid-community/client-side-row-model';
  import { themeQuartz } from '@ag-grid-community/theming';
  import type { GridOptions } from '@ag-grid-community/core';

  const modules = [ClientSideRowModelModule];
  const theme = themeQuartz.withParams({ fontFamily: 'Inter, sans-serif' });
  let rowData = $state<MyRow[]>([]);
  const gridOptions: GridOptions<MyRow> = { columnDefs: [...] };
</script>

<AgGridSvelte5Component {gridOptions} {rowData} {theme} {modules} />
```

## Testing

AG Grid requires a real browser for integration testing — jsdom doesn't support the DOM APIs AG Grid relies on.

### Unit Tests (jsdom)

Test pure logic extracted into `#lib/utils/grid-config.ts`:

```bash
pnpm run test:run          # Runs unit tests only (jsdom)
```

Covers: sort field mapping, pagination math, responsive tiers, column visibility, duration comparators, column metadata.

### Browser Tests (Vitest Browser Mode + Playwright)

Test AG Grid integration in a real Chromium browser via `vitest-browser-svelte`:

```bash
pnpm run test:browser      # Runs browser tests (Playwright drives the installed Google Chrome)
pnpm run test:browser:watch  # Watch mode for browser tests
pnpm run test:all          # Runs both unit + browser tests
```

**First-time setup:** none on macOS: `vitest.config.browser.ts` uses the installed Google Chrome. On other machines, either set `PW_CHROMIUM_EXECUTABLE` to a Chrome/Chromium binary or run `npx playwright install chromium`.

Browser tests cover what jsdom cannot:

- Grid lifecycle (`onGridReady`, GridApi availability)
- Cell rendering (thumbnails, SVG icons, links)
- Column sorting (header clicks, sort model)
- Grid API operations (column visibility, `sizeColumnsToFit`, `domLayout`)
- Row ID mapping and data access

Test files: `tests/browser/ag-grid-integration.test.ts`
Fixture: `tests/browser/fixtures/AGGridTestHarness.svelte`

### Architecture

```
vitest.workspace.ts          # Workspace: unit (jsdom) + browser (playwright)
vitest.config.browser.ts     # Browser project config
tests/
├── browser/
│   ├── ag-grid-integration.test.ts  # Browser-mode AG Grid tests
│   ├── fixtures/
│   │   └── AGGridTestHarness.svelte # Minimal AG Grid for testing
│   └── mocks/
│       ├── app-environment.ts       # $app/environment mock
│       ├── app-navigation.ts        # $app/navigation mock
│       └── app-stores.ts            # $app/stores mock
├── components/              # jsdom component tests
└── unit/                    # jsdom pure function tests
```

## Do NOT

- Import from `ag-grid-community` (use `@ag-grid-community/*`)
- Import AG Grid CSS (use `withParams()` on a theme: Activity uses `LIBRARY_GRID_THEME` from `#lib/utils/grid-theme`; Plan uses `themeBalham` with `GRID_THEME_PARAMS`)
- Use `AgGridSvelte` (use `AgGridSvelte5Component`)

## Rules and gotchas

**Column visibility:** set it only through `views` on the column's `LIBRARY_COLUMNS` entry (`#lib/utils/libraryColumns/`): the tier each view first shows it at. Tiers: xs (<445px), sm (445-639px), md (640-899px), lg (900px+). `defaultColumnVisibility` derives the layout and `ContentLibrary.svelte` applies it, with a saved layout on top. See [add-grid-column](../../.claude/skills/add-grid-column/REFERENCE.md#decision-8-visibility-the-column-picker) Decision 8.

**Grid remount gotcha:** the `cardMode` breakpoint (<860px) and the error state unmount `AgGridSvelte5Component`, creating a new Grid API on return. Re-apply imperative column state (`setColumnsVisible`, `applyColumnState`, the session column-picker override) from an `$effect` that reruns on `gridReady`, not only when the user changes it.

**AG Grid reports changes made by code as events too.** `onSortChanged`: act only on `event.source === 'uiColumnSorted'`. `onFilterChanged` with `source: 'api'` covers both code-set filters and column removal: don't write those back to the URL.

**A Svelte action that moves a node out of its component** returns `destroy: () => node.remove()`, and the moved node sits inside a stationary wrapper: it can't be the component's first or last element.

**The grid theme sets `position: relative` on header elements,** so a utility class alone can't position one absolutely.

**Grid column APIs can't run from `onGridReady`:** `setColumnsVisible`/`applyColumnState` called from `onGridReady` (or an effect it triggers) throws `Cannot read properties of undefined (reading 'setColumnMovingCss')` (body controller not ready). One animation frame is not always enough: use `createGridHandle().afterFrame` (`lib/utils/gridHandle.svelte.ts`), which also waits for a timer and skips a destroyed grid. The throw also kills the Plan grid's `onRowDragEnd`, so drag-reorder silently stops saving.

**Grid colours come from theme tokens, not hex.** `src/lib/utils/grid-theme.ts` (`GRID_THEME_PARAMS`, unit-tested to contain no raw colours) feeds `withParams` on the base theme (`LIBRARY_GRID_THEME` = `themeBalham` plus quieter headers; Plan = `themeBalham` with the shared params), so the grid follows the theme picker. Balham is Quartz with half the padding (`spacing` 4px vs 8px); `rowHeight`/`headerHeight` are pinned by the params, so it changes width, not height. Zebra/hover use `--color-row-alt` / `--color-row-hover` / `--color-row-accent`, derived in `src/lib/theme/derive.ts` (so custom themes get them too). Adding a derived token means: `DerivedTokens` + `toCssVarMap` + `clearInlineThemeVars` in `store.svelte.ts`, the default `@theme` block in `app.css`, and the four `[data-theme]` blocks (regenerate with `npx tsx gen-preset-css.mjs`; for a new token `git diff` must show only additions). Changing how an existing token is _derived_ changes every preset block and the default block's values; `tests/unit/theme/css-agreement.test.ts` fails until `app.css` is regenerated. Row hover is a foreground wash (not primary-driven) so dimming the primary never erodes hover-vs-zebra; an authored neutral with chroma >= 0.004 keeps its own hue.

**AG Grid paints row hover on `.ag-row-hover::before`**, above the row background and below cell content. So an opaque hover colour is safe and keeps hover identical on odd and even rows (an alpha hover composites differently over the zebra). The left hover bar is an `inset` box-shadow on that same `::before` (`app.css`).

**Column minimum widths must fit the page container.** The Library page (`/content-library`) is capped at `max-w-screen-xl` (1280px), leaving a 1212px grid, and each default lg set's minimums must sum to at most that (`library-columns.test.ts`). Every column's floor is `headerMinWidth` (`lib/utils/grid-header-width.ts`): the label measured from Geist's own glyph widths (`grid-header-metrics.ts`, regenerate with `scripts/gen-header-metrics.py`) plus padding, sort arrow and funnel read from the theme (`headerChrome`), so a heading never truncates or runs into its funnel. An explicit colDef `minWidth` only raises that floor (for cell content). Changing the header layout in `app.css` means changing `headerChrome` too, and the Activity label's uppercase and letter-spacing (`.activity-grid .ag-header-cell-text`) are mirrored in `LIBRARY_HEADER_TEXT_CASE` (a test checks they agree). The `?f.type=youtube` URL filter goes through the grid's filter model, so the mobile card list (grid unmounted) ignores it.

**AG Grid custom cell renderers inherit `white-space: nowrap`** from `.ag-cell`. A wrapping or `line-clamp-*` title in a renderer needs explicit `whitespace-normal`, or it stays on one line and overflows.

**A tight AG Grid `rowHeight` clips descenders** (g/y/p/q/j) on a `line-clamp-2` title: the row's `overflow: hidden` cuts the last line when content height is marginally under `rowHeight`. A 2-line `text-[13px] leading-[1.5]` title (~39px) needs ~64px, not 45-50px. After changing `rowHeight` or the title's font-size/line-height/clamp count, zoom into a rendered row to verify.

**AG Grid scroll behaviour (Activity table):** the `perspectize` and `item` columns are `pinned: 'left'` and `app.css` forces the horizontal scrollbar visible (`.ag-body-horizontal-scroll-viewport` and the `.ag-horizontal-left/right-spacer` gutters), because a mouse has no sideways-scroll gesture and macOS overlay scrollbars hide until used. Columns are `flex` + `sizeColumnsToFit()`, so the grid only overflows once the picker enables enough columns (25 in total).

**Cloud-feasible visual check of the Activity grid (no Clerk, no backend):** `VITE_DEMO_MODE=true pnpm exec vite dev`, open `/?demo_as=alice`, and Playwright-`route('**/graphql*')` (every request is tagged `?op=<name>`, which `**/graphql` does not match) mock `ListContent` (`content.items` needs `contentType: 'YOUTUBE_VIDEO'` or the default Type filter hides every row) and `Me`. Launch Chromium with `ignoreDefaultArgs: ['--hide-scrollbars']`, or scrollbar styling can't be seen.

**No Set Filter in AG Grid Community.** For a small fixed value set, use a custom checkbox filter like `ContentTypeFilter` (`#lib/utils/contentTypeFilter.ts`, `{ filterType: 'set', values }` model) plus `kind: 'set'` in the column's `filter` rule (add-grid-column skill, Decision 6).

**Custom AG Grid filter/cell components (vanilla `IFilterComp` classes) _are_ jsdom-testable:** instantiate, call `init()` with a stub `filterChangedCallback`, assert on `getGui()`. Mount the GUI first (`document.body.replaceChildren(filter.getGui())`): `.click()` on a detached checkbox fires no `change` event (see `tests/unit/contentTypeFilter.test.ts`).

**Browser tests: wait for cells, not rows.** AG Grid creates `.ag-row` before cell renderers draw, so a count right after `waitForGridReady()` can see 0 cells. Poll: `await expect.poll(() => document.querySelectorAll(sel).length).toBe(n)`.
