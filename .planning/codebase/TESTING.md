# Testing Patterns

**Analysis Date:** 2027-01-01

## Test Framework

**Runner:**
- Backend: Go `testing`; gqlgen test client; go-sqlmock for repository query tests. Make targets in `backend/Makefile`.
- Frontend: Vitest 5 with two projects, defined in `frontend/vite.config.ts` (`unit`, jsdom, globals on, setup file `frontend/tests/setup.ts`) and `frontend/vitest.config.browser.ts` (`browser`, Playwright Chromium via `@vitest/browser-playwright`, `vitest-browser-svelte`).
- E2E: Playwright (`frontend/demo/playwright.config.ts`) against the demo stack. Projects: `e2e` (tours and flows) and `record` (video and screenshots).

**Assertion Library:**
- Go: testify (`assert`, `require`).
- Frontend: Vitest `expect` with `@testing-library/jest-dom` matchers and `@testing-library/svelte` for rendering.

**Run Commands:**
```bash
# backend/
make test                      # go test -v -cover -coverpkg=./internal/...,./pkg/... ./...
make test-coverage             # coverage.out + coverage.html
go test -p 1 -v -race ./...    # CI mode (serial: tests share one database)
go vet -tags perf ./internal/perf/...   # compile the build-tagged perf harness (CI runs this)
make mutate / make mutate-diff # Gremlins; always through make
make deadcode                  # report-only dead-code scan

# frontend/
pnpm run test:run              # unit project, once
pnpm run test                  # unit project, watch
pnpm run test:coverage         # unit project with v8 coverage (CI gate)
pnpm run test:browser          # browser project (VITEST_BROWSER_VIDEO=1 records video)
pnpm run test:all              # both projects
pnpm run demo:test             # Playwright e2e (or `make demo-test` at the repo root)
pnpm run demo:record           # Playwright record project
pnpm run mutate                # Stryker (also mutate:chunked, mutate:incremental)
pnpm run check                 # svelte-check --tsgo (type check, CI runs it)
scripts/arch-check.sh          # ESLint architecture rules, cycles, size ceilings (CI runs it)
```

Run targeted tests while iterating, for example `pnpm exec vitest run tests/components/FilterChips.test.ts`, and run full suites only before a push.

## Test File Organization

**Location:**
- Backend black-box tests sit in `backend/test/<area>/` as external packages (`package services_test`). Areas: `services`, `resolvers`, `repositories`, `domain`, `config`, `database`, `demo`, `server`, `realtime`, `messaging`, `graphql`, `youtube`, `roundtrips`.
- Backend white-box tests sit beside the code in `backend/internal/**`, `backend/pkg/**` and `backend/cmd/**`. sqlmock repository tests live in `backend/internal/adapters/repositories/postgres/`, for example `query_count_test.go` and `paging_contract_test.go`.
- Frontend: nothing is co-located in `frontend/src/`. Tests live under `frontend/tests/`:
  - `tests/components/` renders components (about 120 files, plus subfolders `declare/`, `interlinear/`, `webpage/`).
  - `tests/unit/` covers utils, hooks, cache contracts and theme/font logic (about 200 files; subfolders `contentTypes/`, `fieldSelection/`, `fonts/`, `theme/`).
  - `tests/utils/` holds a few more pure-logic tests.
  - `tests/browser/` holds browser-project tests (`ag-grid-integration.test.ts`, `column-charts.test.ts`, `library-list-timing.test.ts`, `plan-grid-timing.test.ts`, `rumTimings.test.ts`, `demo-sign-in.test.ts`).
  - `tests/helpers/` and `tests/components/fixtures/` hold shared harnesses.
  - Put new logic tests in `tests/unit/`. Put component rendering tests in `tests/components/`.
- E2E: `frontend/demo/tours/*.tour.ts`, `frontend/demo/flows/*.spec.ts`, fixtures in `frontend/demo/fixtures.ts`.

**Naming:**
- Backend: `<topic>_test.go`, with a topic suffix for split files.
- Frontend: `<Component>.test.ts` for components; `<topic>.test.ts` for units; `hooks-<hookName>.test.ts` for hooks (`frontend/tests/unit/hooks-useAddMovie.test.ts`); `<Component>.<aspect>.test.ts` for split component tests (`ContentDetailsModal.webpage.test.ts`). Some older unit files use kebab-case (`query-cache-contract.test.ts`, `column-relevance-callout.test.ts`); match the neighbouring files.

## Test Structure

**Suite Organization (Go):** name `Test<Unit>_<Behaviour>`; call `t.Helper()` in helpers; `require` for preconditions, `assert` for checks.
```go
func TestSanitizeReview_StripsScriptTags(t *testing.T) {
	in := `<p>hello</p><script>alert(1)</script>`
	got := sanitizeReview(in)
	assert.Equal(t, "<p>hello</p>", got)
}
```

**Suite Organization (Vitest):** a small `renderX()` factory per file, or the shared helper in `frontend/tests/helpers/render.ts`; one `it` per distinct UI state.
```ts
function renderChips(filterModel: Record<string, any>, gridApi = mockGridApi()) {
	return render(FilterChips, { props: { gridApi, filterModel } });
}

describe('FilterChips', () => {
	beforeEach(() => vi.clearAllMocks());

	it('renders nothing when no filters are active', () => {
		const { container } = renderChips({});
		expect(container.textContent?.trim()).toBe('');
	});
});
```

**Test-worthiness (from the global testing rule):** a UI element with one fixed state needs no unit test; inspect it visually. A stateful element (toggles, multi-step flows, conditional rendering, open/closed states, data-driven variants) needs one test per distinct state, and the test names the state.

**Patterns:**
- Setup: `beforeEach` with `vi.clearAllMocks()` in the frontend; `t.Setenv("KEY", "")` in Go to isolate config (see `clearConfigEnvVars` in `backend/test/config/config_test.go`).
- Components that need a QueryClient render through `frontend/tests/helpers/TestWrapper.svelte`. Inside it, use the dotted tag `<wrapped.Comp {...props} />`. Svelte 5 treats only dotted-member tags as dynamic; `<component ...>` renders nothing and assertions pass vacuously.
- Assertions on `invalidateQueries` mocks pass even when the key matches no cache entry. Keep them for branch coverage, and add a real-client eviction test for cache behaviour.

**Load stability** (`.docs/CI_STABLE_TESTS.md`): tests that pass alone but fail in the full run usually hit a cold module-transform cost. Pay it in `beforeAll` or at module top level with `frontend/tests/helpers/warmUp.ts`:
- `preloadLazy(() => import(...))` for `{#await import()}` targets and for modules imported inside test bodies.
- `warmUpRender(Comp, props)` or `warmUp` for heavy first renders.

Never skip a test, add retries, or raise a global timeout. A per-test timeout needs a comment explaining why (for example `SettingsDialog.test.ts` theme section: `it(name, fn, 15000)`).

## Mocking

**Backend:** hand-written port mocks with function fields and defaults. No mock framework.
```go
type mockUserRepository struct {
	getByIDFn func(ctx context.Context, id int) (*domain.User, error)
}

func (m *mockUserRepository) GetByID(ctx context.Context, id int) (*domain.User, error) {
	if m.getByIDFn != nil {
		return m.getByIDFn(ctx, id)
	}
	return nil, domain.ErrNotFound
}
```
See `backend/test/services/user_service_test.go`. A `mockContentRepository` exists in both `backend/test/services/` and `backend/test/resolvers/`. Adding a port method means updating every mock that implements the port.

**Frontend:** `vi.mock` with `vi.hoisted` handles (`frontend/tests/unit/hooks-useAddMovie.test.ts`):
```ts
const { mockGraphqlRequest } = vi.hoisted(() => ({ mockGraphqlRequest: vi.fn() }));
vi.mock('#lib/queries/client.js', () => ({ graphqlRequest: mockGraphqlRequest }));
vi.mock('@tanstack/svelte-query', () => ({
	createMutation: vi.fn((optionsFn: () => any) => {
		capturedMutationOptions = optionsFn();
		return { mutate: vi.fn(), isPending: false };
	}),
	useQueryClient: vi.fn(() => ({ invalidateQueries: mockInvalidateQueries })),
}));
preloadLazy(() => import('#lib/queries/content/useAddMovie.js'));
```
- Global mocks in `frontend/tests/setup.ts`: `$app/env`, `$app/navigation`, `$app/state` (exports a mutable `mockPageState`), `$app/stores`, favicon, `IntersectionObserver` (fires at once), `localStorage`, `matchMedia`. Child stubs and harnesses live in `frontend/tests/helpers/*.svelte`.
- A component that gains a `useX` hook must mock that hook in its tests whenever they render without a QueryClient provider. An unmocked hook calls the real `useQueryClient()` and throws.
- Browser project aliases `svelte-clerk`, `$app/env`, `$app/navigation`, `$app/state` and `$app/stores` to stubs in `frontend/tests/browser/mocks/`.
- Tests that need demo mode (no Clerk provider) call `vi.hoisted(() => vi.stubEnv('VITE_DEMO_MODE', 'true'))` at the top of the file. Do not put the stub in a config-level `define`; it leaks into the unit project.
- Grid code: AG Grid does not render in jsdom. Extract logic into pure functions (`frontend/src/lib/utils/grid-config.ts`, `frontend/src/lib/utils/libraryColumns/`) and unit-test those; test grid behaviour in `frontend/tests/browser/`.

**What to Mock:** ports, network wrappers, toasts (`svelte-sonner`), navigation, auth facade.

**What NOT to Mock:** the database in repository and round-trip tests; the `QueryClient` in cache-contract tests (use `frontend/tests/helpers/queryBudget.ts` with a real client).

## Fixtures and Factories

- Backend: `backend/test/repositories/helpers_test.go` (`openTestDB`, `mustCreateUser`, which uses time-salted names so a persistent database stays valid); `backend/test/roundtrips/harness_test.go` (`newHarness`, `h.user`, `h.content`, `h.roundTrips`); `backend/test/messaging/harness_test.go`; demo data in `backend/internal/demo/fixtures.go`; cross-stack data in the repo-root `testdata/` and `data/bible/`.
- Frontend: host components in `frontend/tests/components/fixtures/`; browser harnesses in `frontend/tests/browser/fixtures/` (for example `AGGridTestHarness.svelte`, `ContentLibraryHarness.svelte`); query-budget helpers in `frontend/tests/helpers/queryBudget.ts` (`makeClient`, `countingFetch`, `mountConsumers`, `seed`, `invalidationOutcome`); E2E fixtures in `frontend/demo/fixtures.ts`.

## Coverage

**Requirements:**
- Backend: no threshold. CI runs `go test -p 1 -v -race ./...` and collects no coverage. `make test` uses `-coverpkg=./internal/...,./pkg/...`.
- Frontend (enforced by the CI `unit` job via `pnpm run test:coverage`, thresholds in `frontend/vite.config.ts`): lines 80, functions 75, branches 75, statements 80. Excluded from coverage: `src/routes/**`, `shadcn/**`, `components/library/ContentLibrary.svelte`, `theme/ColorWheel.svelte`, `tests/helpers/**`, `**/setup.ts`, configs.

**View Coverage:**
```bash
# backend/
make test-coverage             # writes coverage.out and coverage.html
# frontend/
pnpm run test:coverage         # v8 report
```

**Mutation testing:**
- Backend: Gremlins, configured in `backend/.gremlins.yaml` (cross-package mode with schemata). Run `make mutate-diff` (changed lines, same settings as CI) or `make mutate`. Never run bare `gremlins`: the make targets pin the version and keep `DATABASE_URL` away from the tests. Never set `integration: true` in `.gremlins.yaml`.
- Frontend: Stryker, configured in `frontend/stryker.config.json`. `frontend/vitest.config.stryker.ts` is a unit-only copy of the `unit` project; keep it in sync with `vite.config.ts`. Tests that read outside `frontend/` are excluded.
- CI (`.github/workflows/mutation.yml`) is report-only on PRs. A run with no survivors indicates a harness bug, not a pass.

## Test Types

**Unit:** mocked ports and hooks, no database (`frontend/tests/unit`, `frontend/tests/components`; `backend/test/services`, `backend/internal/**`).

**Integration (backend):** DB tests call `t.Skip` when no reachable `DATABASE_URL` is set, so a green run may have tested nothing. Confirm with `-v` that DB tests PASS rather than SKIP. Use a local throwaway database, never the shared database, and run with `-p 1`. Some tests in `backend/test/resolvers/helpers_test.go` are permanent `t.Skip` placeholders.

**Query budget (required for DB or data-fetching changes):** see `.docs/QUERY_BUDGET.md`.
```go
c := querycount.Attach(t, db) // backend/internal/perf/querycount
_, _ = repo.GetByIDs(ctx, ids)
c.AssertExactly(t, 1)
```
- Batch methods: the same statement count for 1 and 50 inputs, and 0 for empty input. Dataloaders: N loads give one service call.
- Whole requests are pinned in `backend/test/roundtrips` (`h.roundTrips(want, token, query, vars)`). `RT_MEASURE=1` prints each statement instead of failing.
- Perf harness (build tag `perf`): `go test -tags perf ./internal/perf/`.
- Frontend: a real `QueryClient` with `frontend/tests/helpers/queryBudget.ts` (example: `frontend/tests/unit/query-cache-contract.test.ts`). Assert both `invalidated` and `untouched` outcomes. Cache-contract tests pin fetch counts: `mountConsumers(client, opts, 3)` gives `fetches() === 1`.

**Browser (frontend):** `frontend/tests/browser/`, run with `pnpm run test:browser`. CI runs it in `frontend-test.yml` with headless Chromium, and a red browser step is a real failure. Locally, the config drives the installed Google Chrome on macOS; `PW_CHROMIUM_EXECUTABLE` overrides the binary. Screenshot and video output goes to `SV_SCREENSHOTS_DIR` (default is a path on the developer's machine, so set it when running elsewhere). Video is opt-in with `VITEST_BROWSER_VIDEO=1`. Wait for AG Grid cells, not rows:
```ts
await expect.poll(() => document.querySelectorAll(sel).length).toBe(n);
```

**E2E:** Playwright against the demo stack (`docker-compose.demo.yml`, `make demo-up`, `make demo-test`). Demo tours run with `workers: 1`. The CI `demo-e2e` job runs only when demo-related paths change. Demo evidence runs do not create, update or delete data without the owner's explicit OK.

**Duplication and dead code (frontend):** `pnpm run test:duplication` (jscpd, report output) and `pnpm run lint:unused` (knip, report-only).

**CI:**
- `.github/workflows/ci.yml`: backend tests (Postgres service, migrations applied in CI, `go test -p 1 -v -race ./...`), `go build`, `gofmt`, `go vet -tags perf ./internal/perf/...`, and the `demo-e2e` job. Gated on code changes: a docs-only PR skips `test` and `build`.
- `.github/workflows/frontend-test.yml`: `check` (`pnpm run check`), architecture (`frontend/scripts/arch-check.sh`), build, first-load and RUM build checks, `unit` (`pnpm run test:coverage`) and `browser` (`pnpm run test:browser`). Failed-test lists come from `.github/scripts/list-failed-tests.sh`; JSON results are written to `test-results/`.
- `.github/workflows/mutation.yml`: report-only mutation runs.

## Common Patterns

**Async Testing:**
```ts
const { useAddMovie } = await import('#lib/queries/content/useAddMovie.js'); // preloaded above
useAddMovie();
await capturedMutationOptions.mutationFn('tt0133093');
await vi.waitFor(() => expect(mockGraphqlRequest).toHaveBeenCalled());
```

**Error Testing (Go):**
```go
wrapped := fmt.Errorf("something failed: %w", domain.ErrNotFound)
assert.True(t, errors.Is(wrapped, domain.ErrNotFound))
```
Assert on sentinels or error kinds, never on error message text.

**gqlgen client (Go):** decode targets must declare every selected field, or decode into `map[string]json.RawMessage`; the client rejects unknown keys. `first` arrives as a non-nil pointer to the default `10`.

---

*Testing analysis: 2027-01-01*
