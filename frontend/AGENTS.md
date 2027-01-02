# Frontend: Perspectize SvelteKit

SvelteKit SPA (`ssr = false`, `prerender = false`), Svelte 5 runes only.

## Deep Modules

Small interface, lots of work hidden behind it (Ousterhout). The frontend isn't hexagonal; deep modules is about boundary quality, not dependency direction.

- **One folder per domain** — `lib/queries/{content,perspectives,users,categories,…}/` holds the `gql` defs (`index.ts`) _and_ that domain's hooks (`useCreatePerspective.ts`). Only `client.ts`/`keys.ts` are top-level.
- **Import the domain, not its guts** — `import { GET_CONTENT } from '#lib/queries/content'`; components call a hook, never `graphqlClient.request` + cache invalidation inline.
- **Hide cache wiring in the hook** — query keys, `invalidateQueries`, optimistic updates live inside `useX`; callers get `{ mutate, isPending }` and nothing else.
- **No pass-through components** — a wrapper that only forwards props/snippets to one child: inline it or give it state/logic.

## Docs

- [Design Spec](docs/DESIGN_SPEC.md) — Figma design system, color tokens, typography, component specs
- [AG Grid setup](docs/AG_GRID.md)
- Figma: see [Figma Design Workflow](#figma-design-workflow) below
- [Frontend deployment](../.docs/FRONTEND_DEPLOYMENT.md) — read before editing `static/_headers`, `static/_redirects`, stale-chunk recovery (`app.html`, `versionWatch.ts`, `kit.version`) or the web manifest (`static/manifest.webmanifest`), or when a deployed page fails to load a JS chunk
- [Vitest Browser Mode capture](../.docs/VITEST_BROWSER_CAPTURE.md) — read before taking screenshots or recording video from `tests/browser/`

## shadcn-svelte Components

Components live in `src/lib/components/shadcn/` (not `ui/`). Install from `frontend/` with `npx shadcn-svelte@latest add <component> --yes`; the CLI sometimes ignores the `components.json` alias, so if it lands in `ui/`, move it to `shadcn/` and delete the empty `ui/`. Add every new component to the barrel `shadcn/index.ts`.

## Tooling gotchas

**TypeScript 7 runs as `@typescript/native` (npm alias of `typescript@7`); `typescript` stays on 6.x.** `@typescript-eslint/parser` needs TS <6.1, and TS 7.1 needs a `contentMappers` setup for svelte-check, so keep both and `@typescript/native` on 7.0. Type-check with `pnpm run check` (passes `--tsgo`), not raw `node_modules/@typescript/native/bin/tsc` (16 false errors on `*.svelte` imports).

**Phantom `pnpm run check` errors after a branch switch or a moved file:** delete `frontend/.svelte-kit/.svelte-check` and rerun.

**`pnpm exec` must run from `frontend/`** (repo root fails with `ERR_PNPM_RECURSIVE_EXEC_NO_PACKAGE`). Use `pnpm --dir frontend exec ...`.

**Cloud/CI sandboxes start with no `frontend/node_modules`**, and `check`/`test:run` then fail with confusing module-resolution errors. Run `pnpm install --frozen-lockfile --config.engine-strict=false` once in `frontend/` (cloud Node 22.22.0 fails jsdom's ^22.22.2 engine check otherwise; easy to miss when output is redirected).

**Run `pnpm install` right after checking out a branch with dependency changes**, before trusting any baseline. Stale `node_modules` makes a missing package look like "pre-existing" `check` errors and test failures (one effort carried a wrong 7-errors/8-failures baseline that was entirely a missing `graphql-ws`).

**`pnpm-lock.yaml` merge conflicts:** take either side (`git checkout --theirs frontend/pnpm-lock.yaml`), then `pnpm install --dir frontend`. Use `--dir`, not `cd`, to avoid hook/shell side effects that can switch branches mid-operation.

## Svelte 5 Patterns

Runes only: `$state`, `$derived`, `$props` (`let { data, children } = $props()`), `$effect`, `{@render children()}`, `onclick={…}`. No Svelte 4 syntax (`$:`, `export let`, `<slot />`, `on:click`). Derive with `$derived`, never in `$effect`.

**Runes in a plain module need the `.svelte.ts` extension.** A rune in a bare `.ts` file fails at build/type-check with no error pointing at the cause. Name shared reactive modules `foo.svelte.ts` (see `lib/theme/store.svelte.ts`).

**`$effect` tracks only state read _synchronously_ in its body.** A value read solely inside a `setTimeout`/`Promise`/`await` callback is not a dependency, so the effect never re-runs. For a debounce, copy the value to a local first (`const term = searchTerm;`) and use the local in the timer (see `CategoryTypeahead.svelte`).

**An `$effect` that writes a `$state` var and then reads it back loops** (`effect_update_depth_exceeded`), even when the value is unchanged. Read from a local `const` derived off the source prop instead (see `PerspectivePopover.svelte`'s `existingPerspective` reset effect).

**An Escape handler inside a bits-ui dialog must run in the capture phase, or the dialog closes on the same keypress.** bits-ui listens on `document` in the bubble phase and registered first, so a bubble-phase listener (including `<svelte:document onkeydown>`) is too late for `stopPropagation`, and `onEscapeKeydown` gets a cloned event (`defaultPrevented` lost). Register `document.addEventListener('keydown', h, { capture: true })` in an `$effect` with cleanup, and `stopPropagation()` only while your inner element (popover, pin) is showing, so a second Escape still closes the dialog. See `interlinear/InterlinearPassage.svelte` and its bubble-phase `document` spy test.

## Auth (Clerk + demo mode)

**Use the auth facade, not `svelte-clerk`, in components:** `useAuthState()` (`#lib/auth/useAuthState`), `getAuthToken()` (`#lib/auth`), and `components/auth/{AuthShow,SignInTrigger,UserMenu}.svelte`. With `VITE_DEMO_MODE=true` there is no `ClerkProvider`, so a direct `useClerkContext()`/`<Show>` crashes demo mode (and the `demo-e2e` CI job). Keep `#lib/auth` free of `svelte-clerk` imports: under Vitest `$env/dynamic/public` is undefined and unit tests that load it break. See [../.docs/DEMO_MODE.md](../.docs/DEMO_MODE.md).

## First-load performance (Clerk gate)

Outside demo mode nothing renders until `ClerkLoaded`. **Read [docs/FIRST_LOAD.md](docs/FIRST_LOAD.md) before editing** the root layout, `app.html`, chunk groups in `vite.config.ts`, `src/env.ts`, the Library prefetch or RUM timings.

## TanStack Query + GraphQL

**Svelte 5 API (CRITICAL):** pass a function to `createQuery(() => ({ queryKey, queryFn }))`, never an options object, and read results as reactive properties (`query.data`, `query.isPending`), never store syntax (`$query.data`).

**Adding a `useX` hook to a component means mocking it in that component's tests.** Component tests (e.g. `tests/components/PerspectivePopover.test.ts`) `vi.mock` each mutation hook and render without a QueryClient provider; an unmocked hook calls the real `useQueryClient()` and throws.

**`queryKey` must mirror every variable `queryFn` actually sends, including conditionals.** If `queryFn` sends `mode === 'all' ? filter : undefined`, the key needs the same conditional. A key field that doesn't change when the request variable does means TanStack never refetches and silently serves stale data (bug: `ContentLibrary.svelte`'s search hardcoded `search: ''` in the "Loaded" key, so typing or clearing never refetched).

**Field selection:** a customizable table (Library, Plan) builds its list query with `buildTableQuery` (`lib/queries/fieldSelection`) from a base fragment plus each on-screen column's `data` fragment; never hand-write a `content`/`userTodos` list query. The rule, the fragment contract and the minimal-query allowlist: [QUERY_BUDGET.md → Field selection](../.docs/QUERY_BUDGET.md#field-selection).

**Branch on `isPending`, not `isLoading`, for the loading state.** `isLoading = isPending && isFetching`; an offline first fetch is paused (`isPending: true`, `isFetching: false`), so an `isLoading`/`isError`/`data` chain renders nothing. See `interlinear/OriginalLanguage.svelte` and its test.

## Query caching & call budget (REQUIRED for data-fetching changes)

Target: one network call per distinct piece of data, deliberate freshness, exact eviction. Test with a **real** `QueryClient` via `tests/helpers/queryBudget.ts` (examples: `tests/unit/query-cache-contract.test.ts`).

- **One hook, one key per piece of data.** Components needing the same data call the same `useX`, never a second hand-rolled `createQuery`. Test: `mountConsumers(client, opts, 3)` → `fetches() === 1`.
- **Choose `staleTime` on purpose** (default `0` refetches every mount). Immutable → `Infinity`; user-scoped → minutes; lists → ~30–60s. Test: a second mount inside `staleTime` costs 0 calls.
- **Keys come from `queryKeys` (`lib/queries/keys.ts`)** and follow the `queryKey` rule above. Test: `hashKey` changes when each variable changes.
- **Mutations evict exactly what changed** — affected lists/details/aggregates, never a root key (`queryKeys.all`, `content.all()`) "to be safe". Patch optimistically only caches of the _same row shape_, and roll back in `onError`. Test: `seed` affected + unrelated keys, run `onSuccess`, assert both `invalidationOutcome(...).invalidated` and `.untouched`.
- **Mocked `invalidateQueries` assertions pass even when the key matches no cache entry.** Keep them for branch coverage; add a real-client eviction test.
- **Never `removeQueries` an entry a mounted component observes:** the observer waits on it forever. Cancel and reset observed entries; remove only unobserved ones.
- Debounce fetches driven by keystrokes, and keep fetches out of `$effect`s that can loop.
- **An account change evicts by allowlist** (`lib/queries/account/userScoped.ts`): only scripture passages and the Wikidata search survive, and everything else refetches. Content lists, rows, banners and pickers hold the viewer's own private rows even though their queries select no viewer field and their keys carry no viewer, so they must stay evicted. Classify a new `queryKeys` factory in `tests/unit/user-scoped-eviction.test.ts`, and allowlist it only after checking the backend resolver.

Full table: [../.docs/QUERY_BUDGET.md](../.docs/QUERY_BUDGET.md).

## UI conventions

- **Nav labels are one word** (`Header.svelte` `navLinks`: Library, Discover, Compare, Plan); name new top-level pages with a one-word verb.
- **The Library's "Clear filters" button removes filter chips only.** The search text stays, on purpose.
- **Aggregate views don't signal visibility:** no "public" label, Visibility column or public/private toggle; call the rows "perspectives".
- **Toasts:** svelte-sonner, configured once in `TOASTER_PROPS` (`lib/utils/toast.ts`, spread into both `<Toaster>`s in `+layout.svelte`): 2s default, `expand: true` so simultaneous toasts don't overlap. A toast with an action button uses `toastWithAction` (`ACTION_TOAST_DURATION_MS` = 4s); its `secondary` option adds a second choice.
- **User-supplied HTML:** sanitize with `sanitizeHtml` (`lib/utils/sanitize.ts`, DOMPurify) and render through `SafeHtml.svelte`; the backend mirrors the same tag set with bluemonday (`services/sanitize.go`). Change both together. See [.docs/SECURITY.md](../.docs/SECURITY.md#user-supplied-html).
- **Icons:** per-icon imports, `import XIcon from '@lucide/svelte/icons/x'` (kebab-case name). Buttons size icons `size-4`; override with an explicit `size-*`.
- **Feelings picker data** is `lib/data/feelings.ts` (`FEEL_WHEEL`, `EXTENDED_FEELINGS`, `FAMILY_ORDER`); the TMDB mood comparison and keep/remove decisions are in [docs/feelings-tmdb-comparison.md](../docs/feelings-tmdb-comparison.md). themoviedb.org returns 403 to WebFetch and its Vibes emoji list isn't published, so ask the user for a screenshot rather than searching.

## Theme tokens and colour

Tokens live in `src/app.css` under `@theme` (no external pipeline), consumed via Tailwind utilities. Tailwind v4 names them `--color-*` (e.g. `--color-primary`), not bare `--primary` (v3/shadcn).

**Pre-commit colour guard:** the git pre-commit hook (`make install-hooks`; [.docs/HOOKS.md](../.docs/HOOKS.md)) blocks new raw hex/rgb literals in `src/lib/components/**` and `formatting.ts`. Use theme tokens (`.docs/UI_THOROUGHNESS_CHECKLIST.md` §3.3); allowlist an intentional literal inline with a `hex-ok: <reason>` comment.

**Read [docs/THEMING.md](docs/THEMING.md) before editing** theme presets or user fonts.

**A bare `border` class is `currentColor` under Tailwind v4.** Pair it with `border-border` (or `border-b border-border` etc.), or the frame renders in the text colour.

## AG Grid Svelte 5 Setup (CRITICAL)

Uses `ag-grid-svelte5` (bundles AG Grid v32.x). **Do NOT install `ag-grid-community` separately.** Import from `@ag-grid-community/*`, use `AgGridSvelte5Component`, style via `withParams()` on a base theme (Activity and Plan: `themeBalham`). **Read [docs/AG_GRID.md](docs/AG_GRID.md) before editing** a grid, its columns, theme, filters, cell renderers or grid tests.

**Column metadata lives in one place:** `LIBRARY_COLUMNS` (`src/lib/utils/libraryColumns/index.ts`, one `LibraryColumn` per column in the `columns*.ts` files beside it) derives the column picker, sort picker, server/client sort maps, URL filter keys and filter-chip labels. Add a column as one `LibraryColumn` entry; never edit `DATA_COLUMNS`/`SORTABLE_COLUMNS`/`COL_TO_SORT`/`COL_TO_FILTER_KEY`/`COLUMN_LABELS` individually. Each column declares the GraphQL fields it reads beyond `LIBRARY_BASE` as its `data` fragment (`columnFragment`); the list query is built from the fragments of the columns in use (see "Field selection" under TanStack Query + GraphQL).

## Figma Design Workflow

- **[docs/FIGMA.md](docs/FIGMA.md)** — Figma file reference (file keys, pages, variables, code↔Figma mapping)
- **[docs/FIGMA_VERIFICATION.md](docs/FIGMA_VERIFICATION.md)** — Verification guide for Figma Make outputs
- **[Code to Figma Canvas](../.claude/docs/CODE_TO_FIGMA_CANVAS.md)** — Capture running app into Figma to keep designs in sync

**Code-to-Figma capture gotchas:**

- CSP in `app.html` blocks `mcp.figma.com` — temporarily add to `script-src` and `connect-src`, revert after capture
- AG Grid canvas-rendered cells (thumbnails) don't serialize into Figma captures
- SPA hash navigation may not re-trigger auto-capture — reload or click "Send to Figma" manually

## Architecture rules (enforced: `scripts/arch-check.sh`, CI step "Architecture rules")

ESLint (`eslint.config.js`, architecture rules only) and dependency-cruiser (`.dependency-cruiser.cjs`) enforce: F1 components use `useX` hooks, not `createQuery`/`useQueryClient`; F2 components never call `graphqlRequest`/`graphqlClient`; F3 `isPending`, not `isLoading`; F4 no raw hex/rgb colours in UI; F5 `svelte-clerk` only in `src/lib/auth`; F6 query keys from `queryKeys`, never clear the cache; F7 no import cycles; F8 `lib` never imports `routes`, non-component `lib` never imports components.

- **Known violations** are in `eslint-suppressions.json` and `.dependency-cruiser-known-violations.json`; **files over 500 lines** have a ceiling in `.size-ceilings.txt` (tests exempt). All three may only shrink. Never add to them or suppress a rule to get green; fix the code.
- **Off-limits:** don't add lines to a file listed in `.size-ceilings.txt` (e.g. `ContentLibrary.svelte`, `formatting.ts`) or to a file with an entry in `eslint-suppressions.json`. Put new code in a new file beside it and import it.
- **Dead code fails CI** (`scripts/deadcode-check.sh`, knip): a file, export or dependency needs a non-test user. Keeps go in `knip.jsonc` with a reason.
- After fixing a baselined violation run `scripts/arch-check.sh --update` and commit the smaller baselines.

## Self-Verification (Chrome DevTools MCP)

**Mobile/tablet screenshots: use `emulate`, not `resize_page`.** AG Grid and CSS media queries respond only with `isMobile: true`, so `resize_page` alone doesn't trigger responsive column hiding. Example: `emulate({ viewport: { width: 375, height: 812, deviceScaleFactor: 3, isMobile: true, hasTouch: true } })`; reset with `emulate({ viewport: null, userAgent: null })`. Use `resize_page` for desktop breakpoints (768px+).

## Testing Gotchas

**In `tests/helpers/TestWrapper.svelte`, render the component as `<wrapped.Comp {...props} />`** (dotted member). Svelte 5 treats only dotted-member tags as dynamic; `<component …/>` and `<component.default …/>` render nothing, so assertions pass vacuously.

**Date formatting timezone:** `formatDate`/`formatDateCompact` use local time (`toLocaleDateString`). Test with midday UTC (`T12:00:00Z`), not midnight, or dates shift a day in US timezones.

**AG Grid doesn't render in jsdom** (no lifecycle, Grid API or cells). Extract grid logic into pure functions in `#lib/utils/grid-config.ts` (pagination bounds, responsive tiers, comparators) or `#lib/utils/libraryColumns/` (column metadata, sort and filter rules) and renderers/formatters into `#lib/utils/formatting.ts`, and unit-test those. Test grid integration (filter UI, sort clicks, responsive `$effect`s) with Playwright E2E or Vitest Browser Mode. See [add-grid-column](../.claude/skills/add-grid-column/REFERENCE.md#testing) testing section.

**Tests that pass alone but fail in the full run hit a cold cost under load, not a logic bug.** Pay it in `beforeAll` with `tests/helpers/warmUp.ts`: `preloadLazy(() => import(...))` for a component's `{#await import()}` target and for real modules a test body imports, and `warmUpRender(Comp, props)` for a heavy first render. Never skip the test, add retries or raise a global timeout. Only a test whose heavy work repeats on every run gets its own timeout, with a comment saying why (e.g. `SettingsDialog.test.ts` theme section, 28 presets): `it(name, fn, 15000)`. Rules, red/green probe, finding them: [../.docs/CI_STABLE_TESTS.md](../.docs/CI_STABLE_TESTS.md).

**Vitest Browser Mode (`tests/browser/`, `vitest.config.browser.ts`) runs in CI** (`frontend-test.yml`, Playwright Chromium); a red browser step is a real failure. Run it locally first with `pnpm run test:browser --browser.headless=true` (flags go directly, no `--`: after `--` they parse as a file-name filter). Tests needing demo mode (no Clerk) call `vi.hoisted(() => vi.stubEnv('VITE_DEMO_MODE', 'true'))` at the top of the file; a config-level `define` leaks into the unit project and breaks every Clerk-auth unit test. `svelte-clerk` is aliased to a stub in the browser config (the real package needs SvelteKit virtual modules). macOS needs no Playwright download: the config drives the installed Google Chrome (override with `PW_CHROMIUM_EXECUTABLE`).

**`vitest.config.browser.ts` has no Tailwind plugin**, so harness screenshots render utilities unstyled. For a one-off visual check, copy the config with `tailwindcss()` (`@tailwindcss/vite`) added and run `pnpm exec vitest run -c <copy>`; don't commit the copy. Cloud: `PW_CHROMIUM_EXECUTABLE=/opt/pw-browsers/chromium-<ver>/chrome-linux64/chrome` (`ls /opt/pw-browsers`), screenshots via `SV_SCREENSHOTS_DIR`.

**jsdom has no layout,** so wrap and overflow can't be asserted: test the classes and structure, and confirm with a screenshot.

**Regenerate a snapshot by deleting it and rerunning.** `vitest run -u` on the unit project also starts the browser project and hangs.

**A debounce or timeout test asserts at the delay and 1 ms before it,** or a much shorter delay passes.

**Browser Mode harnesses:** one that mounts `AuthUserSync` uses the app's `queryClient` (`#lib/queries/client.js`), else eviction passes vacuously. `expect.poll` times out after 1s: pass `{ timeout }` for refetch chains.

**Mutation testing (Stryker):** `pnpm run mutate:chunked` runs `src/lib` in size-balanced chunks, one report each; `pnpm run mutate` reports only at the end. Both use `vitest.config.stryker.ts`, a unit-only copy of the `unit` project: keep them in sync. Exclude tests that read outside `frontend/` (they fail the sandbox dry run). No TypeScript checker, on purpose (it can't resolve `.svelte` exports). Fix survivors: `pnpm exec stryker run --mutate <file>,<file> --reporters json,clear-text`, list `Survived`/`NoCoverage` from `reports/mutation/mutation.json`, add tests, rerun. Ignore equivalent survivors (`x > undefined` is always false; a guard a callee repeats) and say why in the PR.
