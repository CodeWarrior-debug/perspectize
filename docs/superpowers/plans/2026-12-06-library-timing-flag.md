# Library timing flag Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every GraphQL request identifiable by operation name and let the browser read response sizes (both permanent), and add a build-time flag that reports how long the Library list takes to arrive and be drawn.

**Architecture:** One `fetch` wrapper tags each GraphQL request URL with `?op=<OperationName>`; Faro's URL scrubbing keeps only that tag. The API sends `Timing-Allow-Origin` for its CORS origins. `VITE_RUM_TIMINGS` is parsed in `vite.config.ts` into build-time constants, so with the flag off the timing module is tree-shaken out; with it on, a small recorder times the list request (prefetch and component), notes when rows are drawn, and sends one Faro measurement.

**Tech Stack:** SvelteKit (Svelte 5 runes), TanStack Query, graphql-request, Grafana Faro 2.15, Vitest (unit + Browser Mode), Go + chi.

**Spec:** [docs/superpowers/specs/2026-12-06-library-timing-flag-design.md](../specs/2026-12-06-library-timing-flag-design.md)

## Decisions

Taken without a round trip to the owner (they asked for the superpowers recommendations to be taken and recorded). Each is the recommended option.

| # | Decision | Why |
|---|---|---|
| D1 | **Owner direction:** the request tag and `Timing-Allow-Origin` are permanent, not behind the flag. Only the Library timing event is flagged. | Owner message 2026-12-06. |
| D2 | The tag is a query parameter, `?op=<OperationName>`, on the GraphQL endpoint URL. Not a path suffix, a header, or `performance.mark`. | A path suffix needs a backend route; a header never reaches Faro's resource events; marks need per-call code. The backend ignores query strings on `/graphql`, so no API change. |
| D3 | Tagging happens once, in a `fetch` wrapper passed to `GraphQLClient`, reading `operationName` from the request body. | Covers `graphqlRequest`, `graphqlRequestAnonymous` and any direct `graphqlClient` use, with no per-query code. `graphql-request` resolves `fetch` per call and the wrapper calls `globalThis.fetch` at call time, so Faro's patched `fetch` still sees it. |
| D4 | Faro's URL scrubbing keeps exactly one thing: `op=<valid name>` on a URL whose path ends with the GraphQL endpoint's path. Names must match the backend's `^[A-Za-z_][A-Za-z0-9_]{0,63}$`. Everything else is still stripped. | Keeps the privacy rule (no search text or tokens in URLs) while making requests tellable apart. |
| D5 | The recorder module is imported statically and every use sits behind the build-time constant, instead of a dynamic `import()` behind it. Only the Faro push stays dynamic (Faro is already lazy). | The request clock needs a synchronous timestamp at call time. Rollup drops an unused, side-effect-free module when the constant is `false`; the build check (Task 6) proves it, and the fallback is a dynamic import. Refines the spec's "dynamic import" wording; the spec is updated in Task 6. |
| D6 | One event per route load. `beginLibraryLoad` resets the record; the first drawn report sends it; later redraws (view switch, paging, sorting) send nothing. | "Library load" in the spec means the load the owner waits for, not every refetch. |
| D7 | `render_ms` starts at the later of "list request finished" and "Library component created". `total_ms` starts at the route load function's first line. | A prefetched response can arrive before the component exists; counting from then would hide nothing but inflate `render_ms`. |
| D8 | Sizes come from the resource-timing entry for the tagged list URL (this is what the permanent tag makes possible). A size of 0 means "withheld" and is omitted. | Spec: missing is not zero. |
| D9 | `Timing-Allow-Origin` is set by a small middleware placed directly after CORS and before the rate limiter, using CORS's origin matching (exact, bare `*`, one `*` wildcard inside an entry). `Vary: Origin` goes on every response unless already present. `Timing-Allow-Origin` is set only for an allowed `Origin` (echoed, or `*` for the bare wildcard). A wildcard allowlist with no `Origin` header gets neither header. | A 429 must still be readable by the page, as with CORS (#586). Same origins as CORS, so no new trust surface. |
| D10 | Two PRs: frontend + docs (carries spec, plan, ADR; supersedes #994), and a small backend PR for the header. They can merge in either order. | Different stacks, different CI paths, independent value. |
| D11 | CI runs the "absent when off" build check on the build it already makes. The paired off/on check is a local script (`pnpm run check:rum-build`) run in Task 6 and documented. | A second full build in CI costs minutes on every PR for a check whose failure mode is the first half. The pair run proves the first half is not vacuous. |
| D12 | The flag stays unset everywhere on merge. Turning it on in Sevalla is the owner's call afterwards. | Rollout step 3 of the spec. |
| D13 | Execution: subagent-driven. The backend task runs in parallel in its own worktree; frontend tasks run in order on one branch. | Frontend tasks share interfaces (Tasks 1→2, 3→4→5), so each needs a reviewer before the next starts. |
| D14 | One ADR (0004) records D1–D4 and D9, the choices that are costly to rediscover. | `docs/adr` exists for exactly that. |
| D15 | Call sites gate on `__RUM_TIMING_LIBRARY_LIST__`. The recorder module never reads it, so it stays droppable and its tests run without the flag. | Cost if wrong: a stray ungated call would send the event in an unflagged build, which the off-state tests and the build check catch. |
| D16 | The `/` hop continues the landing record through a consume-once carry, set only when the landing load actually began a record. No timing threshold. | Cost if wrong: phone-launch events mislabelled as cache hits, or the logo path losing its event. |

## Global Constraints

- Setting name `VITE_RUM_TIMINGS`; first timing name `library-list`; build-time constant `__RUM_TIMING_LIBRARY_LIST__`.
- Faro measurement type `library_list_timing`. Values: `request_ms`, `render_ms`, `total_ms`, `rows`, `encoded_bytes`, `decoded_bytes`. Context: `view` (`cards`|`grid`), `source` (`prefetch`|`component`), `cache` (`miss`|`hit`). Missing values are omitted, never 0.
- Tag parameter name `op`; list operation name `ListContent`.
- No search text, filters, user ids or URLs in the event.
- The flag unset means no timing code in the built output (event name absent).
- `ContentLibrary.svelte` is at its 866-line ceiling in `frontend/.size-ceilings.txt`: its net line change must be 0 or less. Put new logic in new files.
- Repo rules: Conventional Commits, one logical change per commit, no chained bash commands, comments explain the code as it stands (no ticket or history), a function or export is live only with a non-test caller.
- Frontend tests: `pnpm run test:run` (unit), `pnpm run test:browser`; typecheck `pnpm run check`; architecture `scripts/arch-check.sh`. Run only the affected tests per task; the whole suite once before the PR.

## Review Focus

Inputs and conditions the spec implies but no happy path exercises, most likely first. Each has its test in the named task.

1. A GraphQL document with no operation name (or an invalid name) → the URL is left untagged and the request still works. (Task 1)
2. The endpoint already carries a query string, or is a relative path → the tag is appended correctly. (Task 1)
3. Faro URL scrubbing must not let anything but `op=<name>` through: a `?op=ListContent&token=x`, a non-endpoint URL with `?op=`, and `page.url` all stay stripped. (Task 2)
4. Cache hit (no request this load) → `cache: hit`, no `request_ms`, and no negative or NaN values. (Task 4)
5. The user leaves the Library and comes back, or switches card/grid or pages after the report → exactly one event per route load, none for redraws. (Tasks 4, 5)
6. Faro missing, blocked, or its push throws → the Library still renders and loads. (Tasks 4, 5)
7. The response size is withheld (0) → the size values are omitted. (Task 4)
8. Origin not on the allowlist, no Origin header, or a lookalike origin → no `Timing-Allow-Origin`. (Task 7)

---

### Task 1: Tag GraphQL requests with their operation name

**Files:**
- Create: `frontend/src/lib/queries/operationTag.ts`
- Modify: `frontend/src/lib/queries/client.ts` (the `GraphQLClient` construction)
- Test: `frontend/tests/unit/operationTag.test.ts`

**Interfaces:**
- Produces:
  - `OPERATION_PARAM = 'op'`
  - `OPERATION_NAME_PATTERN: RegExp` = `/^[A-Za-z_][A-Za-z0-9_]{0,63}$/`
  - `operationNameFromBody(body: unknown): string | null` (a JSON string body whose `operationName` matches the pattern, else null)
  - `tagUrl(url: string, operationName: string | null): string`
  - `taggedFetch: typeof fetch`, which calls `globalThis.fetch(tagUrl(url, operationNameFromBody(init?.body)), init)` for a string or `URL` input and passes anything else (a `Request`) through untouched.

- [ ] **Step 1: Write the failing tests** in `operationTag.test.ts`:
  - `tagUrl('https://api.test/graphql', 'ListContent')` is `'https://api.test/graphql?op=ListContent'`.
  - `tagUrl('https://api.test/graphql?x=1', 'ListContent')` is `'https://api.test/graphql?x=1&op=ListContent'`.
  - `tagUrl('/graphql', 'ListContent')` is `'/graphql?op=ListContent'` (relative stays relative).
  - `tagUrl(url, null)` returns `url` unchanged.
  - `operationNameFromBody(JSON.stringify({ query: 'query ListContent { a }', operationName: 'ListContent' }))` is `'ListContent'`; no `operationName`, an invalid JSON string, a non-string body, and `operationName: 'a-b'` / `'1x'` / a 65-character name all give `null`.
  - `taggedFetch` with a stubbed `globalThis.fetch` (stub **after** import, so it proves the wrapper resolves `fetch` at call time): called with a tagged body it passes the tagged URL and the original `init`; with an untagged body it passes the original URL; with a `Request` input it passes the input through.
- [ ] **Step 2: Run to verify failure:** `pnpm exec vitest run --project unit tests/unit/operationTag.test.ts` (from `frontend/`). Expected: FAIL, module not found.
- [ ] **Step 3: Implement** the four exports in `operationTag.ts`. Use `URL` only to detect a query string, not to rewrite relative inputs (a relative URL must stay relative).
- [ ] **Step 4: Wire it:** in `client.ts` construct `new GraphQLClient(GRAPHQL_ENDPOINT, { fetch: taggedFetch })`. Add a client-level test (in the same test file) that a `graphqlRequestAnonymous` call with `globalThis.fetch` stubbed sends `.../graphql?op=<name>` for a named document.
- [ ] **Step 5: Run tests** (the file above plus `pnpm exec vitest run --project unit tests/unit/telemetry.test.ts`). Expected: PASS.
- [ ] **Step 6: Commit:** `feat(frontend): tag GraphQL requests with their operation name`

### Task 2: Keep the tag when Faro scrubs URLs

**Files:**
- Modify: `frontend/src/lib/telemetry.ts` (`scrubUrls` and a new exported `scrubUrl`)
- Test: `frontend/tests/unit/telemetry.test.ts`

**Interfaces:**
- Consumes: `OPERATION_PARAM`, `OPERATION_NAME_PATTERN` from Task 1; `GRAPHQL_ENDPOINT`.
- Produces: `scrubUrl(url: string, endpoint?: string): string`. It drops the query and hash, except that when the URL's path (origin removed) ends with the endpoint's path and the query holds an `op` parameter whose value matches the pattern, the result keeps `?op=<value>` and nothing else. `stripQuery` keeps its current behaviour and is still exported if it has other callers; otherwise remove it (dead-code rule).

- [ ] **Step 1: Write the failing tests** (extend the existing OTLP/resource cases): `scrubUrl('https://api.perspectize.com/graphql?op=ListContent&token=x')` → `'https://api.perspectize.com/graphql?op=ListContent'`; `…/graphql?x=1` → `…/graphql`; `…/graphql?op=a-b` → `…/graphql`; `https://app.example/page?op=ListContent` → `https://app.example/page`; `/graphql?op=ListContent#frag` (an OTLP `http.target`) → `/graphql?op=ListContent`. Through `scrubItem`: a `faro.performance.resource` style item with `name: 'https://api.perspectize.com/graphql?op=ListContent'` keeps the tag; `meta.page.url` with `?op=ListContent` is stripped; an OTLP `http.url` attribute keeps the tag.
- [ ] **Step 2: Run to verify failure:** `pnpm exec vitest run --project unit tests/unit/telemetry.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `scrubUrl` and make `scrubUrls` call it wherever it called `stripQuery` (string values under `…url` keys, absolute URLs, OTLP attribute values).
- [ ] **Step 4: Run to verify pass**, same command.
- [ ] **Step 5: Commit:** `feat(frontend): keep the operation tag in Faro's scrubbed URLs`

### Task 3: The build-time setting

**Files:**
- Create: `frontend/src/lib/utils/rumTimings.ts`, `frontend/src/rumTimings.d.ts`
- Modify: `frontend/vite.config.ts` (`define`), `frontend/.env.example`
- Test: `frontend/tests/unit/rumTimings.test.ts`

**Interfaces:**
- Produces:
  - `parseRumTimings(env: Record<string, string | undefined>): { libraryList: boolean }`: reads `VITE_RUM_TIMINGS` and `VITE_FARO_URL` from `env`. `libraryList` is true only when `library-list` is among the comma-separated, trimmed, case-insensitive names and `VITE_FARO_URL` is non-empty after trimming. Unknown names are ignored.
  - A global `declare const __RUM_TIMING_LIBRARY_LIST__: boolean` in `rumTimings.d.ts`.
  - `vite.config.ts` calls `parseRumTimings(clerkBuildEnv)` (the build env it already loads) and sets `define['__RUM_TIMING_LIBRARY_LIST__'] = JSON.stringify(parsed.libraryList)`.

- [ ] **Step 1: Write the failing tests:** table cases: unset, empty, spaces only, `library-list`, ` Library-List , other`, `other`, `library-list,library-list`, `library-list` with Faro unset, with Faro `'  '`. Only the cases with a listed name and a Faro URL are true.
- [ ] **Step 2: Run to verify failure:** `pnpm exec vitest run --project unit tests/unit/rumTimings.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the parser, the `.d.ts`, and the `define` entry; document `VITE_RUM_TIMINGS` in `.env.example` (name, example, "needs VITE_FARO_URL", "build time").
- [ ] **Step 4: Prove tests can flip the constant:** add a test that `vi.stubGlobal('__RUM_TIMING_LIBRARY_LIST__', true)` is visible to code under test (a trivial function reading the constant). `__BUILD_INFO__` in `tests/unit/versionInfo.test.ts` is the precedent. If a stub is not seen, give the `unit` project its own `define` override and record how in the test file's header; Tasks 4 and 5 depend on this.
- [ ] **Step 5: Run tests and `pnpm run check`.** Expected: PASS, 0 errors.
- [ ] **Step 6: Commit:** `feat(frontend): VITE_RUM_TIMINGS build-time setting`

### Task 4: The Library timing recorder

**Files:**
- Create: `frontend/src/lib/rum/libraryListTiming.ts`
- Modify: `frontend/src/lib/telemetry.ts` (add `pushMeasurement`)
- Test: `frontend/tests/unit/libraryListTiming.test.ts`

**Interfaces:**
- Consumes: `GRAPHQL_ENDPOINT`, `tagUrl` (Task 1); `__RUM_TIMING_LIBRARY_LIST__` (Task 3, tests stub it).
- Produces, in `telemetry.ts`: `pushMeasurement(type: string, values: Record<string, number>, context: Record<string, string>): Promise<void>`, which awaits `initTelemetry()`, dynamically imports `faro` from `@grafana/faro-web-sdk`, calls `faro.api.pushMeasurement({ type, values }, { context })`, and never rejects.
- Produces, in `libraryListTiming.ts`:
  - `LIBRARY_LIST_OPERATION = 'ListContent'`
  - `listKey(queryKey: readonly unknown[]): string` (`JSON.stringify`)
  - `beginLibraryLoad(startedAt: number): void` (resets the record)
  - `timeListRequest<T>(key: string, source: 'prefetch' | 'component', run: () => Promise<T>): Promise<T>` (records start and end around `run`, only the first request per key, rethrows failures without recording them)
  - `noteLibraryMounted(): void`
  - `reportLibraryDrawn(args: { key: string; view: 'cards' | 'grid'; rows: number }): void` (no-op after the first report of a load; builds and sends the event)
  - `buildLibraryListEvent(...)`: the pure builder behind the report, exported for its test and used by `reportLibraryDrawn`.
  - Size lookup: the single `resource` performance entry named `tagUrl(GRAPHQL_ENDPOINT, 'ListContent')` with both its start and response end inside the recorded request window. Omit sizes when there is no unique match; `encoded_bytes` / `decoded_bytes` only when the entry's `encodedBodySize` / `decodedBodySize` is greater than 0.

- [ ] **Step 1: Write the failing tests** (fake `performance.now` and a stubbed `pushMeasurement` via `vi.mock('#lib/telemetry.js')`):
  - Miss from the prefetch: begin at 0, request 10→110, mounted at 150, drawn at 190 gives `request_ms 100`, `render_ms 40` (from the later of request end and mount, here 150), `total_ms 190`, `rows`, context `source: 'prefetch'`, `cache: 'miss'`, `view: 'cards'`.
  - Prefetched response arrives before the component exists (request end 110, mount 150) → `render_ms` starts at 150, never at 110; request ends after mount (end 200, mount 150) → starts at 200.
  - Cache hit (no request for the key): `cache: 'hit'`, no `request_ms`, `render_ms` from mount.
  - Sizes: entry with `encodedBodySize 43000` / `decodedBodySize 106000` → both values present; entry with 0/0 or no entry → both omitted (not 0).
  - A failed `run` rethrows and a later successful one is the one recorded.
  - A second `reportLibraryDrawn` in the same load sends nothing; after `beginLibraryLoad` again it sends once more.
  - `pushMeasurement` rejecting or throwing does not throw out of `reportLibraryDrawn`.
  - No test asserts a NaN or negative value (clamp at 0 if clocks cross).
- [ ] **Step 2: Run to verify failure:** `pnpm exec vitest run --project unit tests/unit/libraryListTiming.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the module and `pushMeasurement`. Keep the module free of top-level side effects (module-level `let`/`Map` initialisers only), because the build check relies on it being droppable.
- [ ] **Step 4: Run to verify pass**, then `pnpm run check`.
- [ ] **Step 5: Commit:** `feat(frontend): Library list timing recorder`

### Task 5: Wire the timing into the route, the queries and the view

**Files:**
- Create: `frontend/src/lib/components/library/useLibraryDrawnReport.svelte.ts`
- Modify: `frontend/src/routes/content-library/+page.ts`, `frontend/src/routes/+page.ts`, `frontend/src/lib/queries/content/prefetchLibraryList.ts`, `frontend/src/lib/queries/content/useLibraryList.svelte.ts`, `frontend/src/lib/components/library/ContentLibrary.svelte`
- Test: `frontend/tests/browser/library-list-timing.test.ts` (Vitest Browser Mode), `frontend/tests/unit/prefetchLibraryList.test.ts` if one exists (extend it) for the unflagged path

**Interfaces:**
- Consumes: Task 4's `beginLibraryLoad`, `timeListRequest`, `listKey`, `noteLibraryMounted`, `reportLibraryDrawn`; the constant from Task 3.
- Produces: `createLibraryDrawnReport(opts: { key: () => string; cardMode: () => boolean; rows: () => number; loading: () => boolean }): { onFirstDataRendered: () => void }`. Cards: an effect that, once not loading and `rows() > 0`, waits one animation frame and reports `cards`. Grid: `onFirstDataRendered` reports `grid` when `rows() > 0`; when the grid fires it with no rows yet, the report happens when rows first arrive. Both go through `reportLibraryDrawn`, which dedupes.

- [ ] **Step 1: Write the failing browser tests** with the constant stubbed true and `pushMeasurement` mocked: (a) card mode: the measurement is sent after the cards are in the page (poll for the card elements, then assert one call with `view: 'cards'`); (b) grid mode: sent after the grid's first data render (poll for cells, not rows) with `view: 'grid'`; (c) switching card/grid or paging afterwards sends nothing more; (d) a prefetched hit reports `cache: 'hit'`; (e) with the constant false (default) nothing is sent and the Library renders; (f) `pushMeasurement` throwing leaves the Library rendering.
- [ ] **Step 2: Run to verify failure:** `pnpm run test:browser -- tests/browser/library-list-timing.test.ts`. Expected: FAIL.
- [ ] **Step 3: Wire route and queries.** In both `+page.ts` loads, first line: `if (__RUM_TIMING_LIBRARY_LIST__) beginLibraryLoad(performance.now())`. In `prefetchLibraryList` and `libraryListQueryOptions.queryFn`, wrap the request: `__RUM_TIMING_LIBRARY_LIST__ ? timeListRequest(listKey(queryKey), source, run) : run()`. Nothing timing-related may remain outside a constant-guarded branch.
- [ ] **Step 4: Implement `createLibraryDrawnReport`** and use it from `ContentLibrary.svelte`: one import, one `const`, `onFirstDataRendered` in `gridOptions`, `noteLibraryMounted()` in the component init, each behind the constant. The component is at its 866-line ceiling, so pay for those lines in the same change by moving a self-contained block out of it into a new file (candidate: the category-popover state and `handleCategorySelect`, about lines 72 to 110), leaving the component with no more lines than before. Confirm with `scripts/arch-check.sh`.
- [ ] **Step 5: Run the browser tests, the touched unit tests, `pnpm run check` and `scripts/arch-check.sh`.** Expected: PASS.
- [ ] **Step 6: Commit:** `feat(frontend): report Library list timing when the flag is on`

### Task 6: Build check, docs, ADR, spec status

**Files:**
- Create: `frontend/scripts/check-rum-build.mjs`, `docs/adr/0004-operation-tags-and-timing-header.md`
- Modify: `frontend/package.json` (script `check:rum-build`), `.github/workflows/frontend-test.yml`, `.docs/OBSERVABILITY.md`, `frontend/CLAUDE.md`, `docs/adr/README.md`, `docs/superpowers/specs/2026-12-06-library-timing-flag-design.md`
- Test: `frontend/tests/unit/checkRumBuild.test.ts` (against fixture build directories)

**Interfaces:**
- Produces: `node scripts/check-rum-build.mjs <buildDir> --expect absent|present`: scans the built JavaScript for `library_list_timing`; exit 0 when the expectation holds, 1 otherwise, with a message naming the files. `pnpm run check:rum-build` builds twice (flag unset into one directory, `VITE_FARO_URL=https://faro.test/collect VITE_RUM_TIMINGS=library-list` into another) and runs both expectations.

- [ ] **Step 1: Write the failing test** for the script against two small fixture directories (one containing the event name in a chunk, one not): `absent` passes on the clean one and fails on the other, `present` the reverse.
- [ ] **Step 2: Run to verify failure,** then **implement** the script and the `package.json` entry.
- [ ] **Step 3: Run the real pair:** `pnpm run check:rum-build`. Expected: the unset build has no event name, the flagged build has it. If the unset build still contains it, switch the call sites from the static import to a dynamic `import()` behind the constant (decision D5's fallback), record that in the Decisions table, and re-run.
- [ ] **Step 4: CI:** add a step after "First-load check" in `frontend-test.yml`: `node scripts/check-rum-build.mjs build --expect absent`.
- [ ] **Step 5: Docs.** `.docs/OBSERVABILITY.md`: the `VITE_RUM_TIMINGS` setting in the Sevalla build-time table, how to flip it (set the variable on the static site, redeploy the frontend, unset and redeploy after), the Loki queries (`{service_name="perspectize-frontend", kind="measurement"} |= "type=library_list_timing"`, and per-request events by operation with `|= "op=ListContent"`), the nine-loads-per-version rule, and what the tag and `Timing-Allow-Origin` change. `frontend/CLAUDE.md`: one line under the Faro notes pointing at the setting and the tag. ADR 0004 (status Accepted, context, decision D1 to D4 and D9, consequences, revisit when the tag could carry anything but a name) and its row in the ADR index. Spec: set Status to "Approved by the owner's message of 2026-12-06 ("plan and implement the whole thing"), including the permanent request tag and header", add the tag and the permanent header to its Goals, fix the "dynamic import" wording to D5.
- [ ] **Step 6: Commit:** `docs(frontend): document the timing flag and add the build check`

### Task 7: Backend `Timing-Allow-Origin` (separate branch and PR)

Runs in its own worktree slot on `feature/timing-allow-origin`, cut from `origin/main`.

**Files:**
- Create: `backend/internal/server/timing_allow_origin.go`
- Modify: `backend/internal/server/api.go` (`Middleware`: insert directly after the `cors.Handler(...)` line), `backend/CLAUDE.md` (one sentence under CORS), `.docs/OBSERVABILITY.md` (one sentence)
- Test: `backend/internal/server/timing_allow_origin_test.go`, and a case beside `TestMiddleware_RateLimited429CarriesCORSHeaders` in `backend/cmd/server/main_test.go`

**Interfaces:**
- Produces: `TimingAllowOrigin(origins []string) func(http.Handler) http.Handler`. Origin matching follows go-chi/cors: exact match, a bare `*`, and an entry with one `*` inside it. `Vary: Origin` is added to every response unless it is already present, so CORS's own `Vary` survives. `Timing-Allow-Origin` is set only for an allowed `Origin`: the request's `Origin`, or `*` when the allowlist is the bare wildcard. A wildcard allowlist with no `Origin` header gets neither header.

- [ ] **Step 1: Write the failing tests:** wildcard allowlist with an `Origin` header → `Timing-Allow-Origin: *` on any response status, and with no `Origin` header → neither header; listed origin → echoed, `Vary` contains `Origin`; unlisted origin, a lookalike (`https://app.example.com.evil.io`), and no `Origin` header → header absent; `https://*.example.com` matches `https://a.example.com` and not `https://example.com`; through `server.Middleware(Deps{CORSOrigins: [origin], RateLimitPerMin: 1, ...})` the second request's 429 carries the header; the downstream handler's own headers are untouched.
- [ ] **Step 2: Run to verify failure:** `go test ./internal/server/ ./cmd/server/ -run 'TimingAllowOrigin|RateLimited429' -count=1` (from `backend/`). Expected: FAIL, undefined.
- [ ] **Step 3: Implement** `TimingAllowOrigin` and add it to `Middleware` right after CORS, with a comment saying why it sits before the rate limiter.
- [ ] **Step 4: Run** `go build ./...`, `gofmt -l .` (empty), `go test ./internal/server/... ./cmd/server/... -count=1`, and `scripts/arch-check.sh`. Expected: all pass.
- [ ] **Step 5: Commit:** `feat(backend): send Timing-Allow-Origin for CORS origins`

### Task 8: Verify end to end and open the PRs

Done by the main session, not a subagent.

- [ ] **Step 1:** Run the full suites once: `go build ./...`, `gofmt -l .`, `go test ./...` in `backend/`; `pnpm run test:run`, `pnpm run test:browser`, `pnpm run check`, `scripts/arch-check.sh` in `frontend/`; `pnpm run check:rum-build`. Report counts, not "passes".
- [ ] **Step 2:** Local run on the verification slot (pr-verification skill): backend and frontend from this checkout, `VITE_FARO_URL` pointed at a throwaway local listener that logs what Faro posts, `VITE_RUM_TIMINGS=library-list`. Load the Library signed out (read-only, no sign-in needed for the public list). Evidence: the network list showing `…/graphql?op=ListContent`, `curl -i -H 'Origin: <local frontend origin>'` against the local API showing `Timing-Allow-Origin`, and the logged `library_list_timing` measurement with sizes present. Stop the listener and release the slot.
- [ ] **Step 3:** Open the frontend PR from `feature/library-timing-flag` (feature template, QA Acceptance Criteria, `needs-demo-evidence` or `ready for review` per evidence, Session Learnings) and the backend PR from `feature/timing-allow-origin`; close #994 as superseded; run `release-slot.sh` for both slots; remove the finished stray worktree.
