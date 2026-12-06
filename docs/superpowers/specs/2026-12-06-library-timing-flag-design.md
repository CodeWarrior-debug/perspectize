# Library timing flag — Design

**Date:** 2026-12-06
**Status:** Approved by the owner's message of 2026-12-06 ("plan and implement the whole thing"), including the permanent request tag and header.
**Size:** small change (one frontend module, one setting, docs). The optional backend header is a separate PR.

## Intent

Tell, from real devices, how long the Library list takes to reach the phone and when every card or row is on screen, and be able to switch that measurement on and off per deployment.

Why: a change to Library loading (column-driven field selection, which cut the default list response from about 106 KB to 43 KB) measured as slightly slower on a laptop and felt much faster on a phone. Nothing we collect could settle it, so the question stayed a matter of impression. The measurement should be on while someone is investigating and cost nothing otherwise.

## What the owner decided, and what is my call

**Decided by the owner:** measure Library loading from real devices, and make it switchable on and off through a deployment setting.

**My calls, for the owner to confirm or change:**

- The setting is a build-time list (`VITE_RUM_TIMINGS`), not a runtime flag.
- Three clocks (`request_ms`, `render_ms`, `total_ms`), with `total_ms` counted from the start of the route load.
- What "drawn" means in card view and in grid view.
- The `source` and `cache` context fields.
- A build-output check that the code is absent when the setting is off.
- At least nine loads per version before calling a difference.
- A separate backend PR for `Timing-Allow-Origin`, and omitting sizes (rather than sending 0) until it ships.
- The measurement name, `library_list_timing`.

## What exists today (and what is missing)

- **Telemetry is already one deployment switch.** `VITE_FARO_URL` unset means the app sends no monitoring data at all (`frontend/src/lib/telemetry.ts`). Set at build time on the Sevalla static site (`.docs/OBSERVABILITY.md`).
- **The only phone-side figure for the Library is Largest Contentful Paint.** On a phone it is the first card's title. It counts from the start of page load, so it includes loading the app and signing in, and it says nothing about when the list finished.
- **Faro already reports each API request's duration from the browser** (`faro.performance.resource` events). Two gaps: every request goes to the same `/graphql` address, so the Library list cannot be told apart from other requests; and the size fields arrive as 0, because the API does not send `Timing-Allow-Origin`, so the browser withholds them.
- **Server-side timing is already good** (request logs and traces carry operation name, duration and response size) but it is only the server's half: no network time, no parsing, no drawing.
- **The list request often starts before the app does.** `prefetchLibraryList` fires it from the route load, before Clerk is ready, and `ContentLibrary` then reads the same cache entry. A measurement taken only inside the component would miss the request or measure a cache hit.

## Goals

- One build-time setting turns the Library timing on or off. Off costs nothing, including bundle size.
- Every GraphQL request is tagged with its operation name (`?op=<OperationName>`), and the API sends `Timing-Allow-Origin`, so response sizes are readable. Both are permanent, not behind the setting: they make every request in Faro's resource events identifiable, and they carry no data (see [ADR 0004](../../adr/0004-operation-tags-and-timing-header.md)).
- When on, each Library load reports: how long the list took to arrive, how long it took to draw, how long the whole thing took from the start of the route load, the row count, the response size, and whether the view was cards or grid.
- Reusable: the next timing (Plan, Discover) is a new name on the same setting, not a new setting.

## Non-goals

- A general performance-monitoring framework, sampling, or dashboards. The result is read with a Loki query (below).
- Thumbnail loading. "Drawn" means the rows are in the page, not that their images have arrived.
- Changing the existing web-vitals or per-request events.
- A switch that works without a redeploy (see Approaches).

## Anti-goals (this would be a failure even if it works)

- It slows the first paint or the scroll of the list it measures.
- It ships in the bundle when off.
- It breaks the Library when Faro is absent, blocked by an ad blocker, or the setting is malformed.
- It sends anything about the person: no search text, filter values, user ids, or URLs beyond what Faro's existing scrubbing already allows.

## Approaches considered

|                                 | How                                                                | Trade-off                                                                                                                                                                                                            |
| ------------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. Build-time list (chosen)** | `VITE_RUM_TIMINGS=library-list`, read when Sevalla builds the site | Same pattern as `VITE_FARO_URL`. Off is truly absent from the bundle. Flipping it means changing the variable in Sevalla and redeploying (a rebuild of a few minutes).                                               |
| B. Runtime flag from the API    | The app asks the API on load whether to measure                    | No frontend rebuild, but Sevalla applies environment-variable changes on the next deployment of the backend too, so a redeploy is still needed. Adds a request to every page load, and the code ships even when off. |
| C. Always on, sampled           | Measure a fraction of loads all the time                           | Constant (small) cost and noise in the data for the sake of a switch nobody needs. Sampling also makes before/after comparisons slower to reach a useful sample size.                                                |
| D. Per-browser switch           | `?rum=library` or a localStorage key                               | Good for one person's debugging, but it says nothing about other devices, and the code ships even when off. Could be layered on A later.                                                                             |

A is chosen because it matches how monitoring is already switched, and because off can be removed from the build entirely.

## Design

### The setting

- `VITE_RUM_TIMINGS`: a comma-separated list of timing names. Unset, empty, or only unknown names means off. Names are trimmed and compared case-insensitively. An unknown name is ignored, not an error.
- The first name is `library-list`.
- **Parsed once, at build time, in `vite.config.ts`.** A small pure function (a sibling of `clerkScript.ts`, whose Clerk values `vite.config.ts` already derives from the build env) turns the list into one boolean per timing name. Each boolean reaches the app as a build-time constant through `define`, the way `__BUILD_INFO__` does. The app never parses the list.
- A constant is `true` only when its name is listed and `VITE_FARO_URL` is also set in the same build env. With Faro off there is nowhere to send the event, so every constant is `false`.
- Listed in `frontend/.env.example`, and added to the Sevalla build-time table in `.docs/OBSERVABILITY.md`.

### Off means absent

The timing module is imported statically, and every use of it sits behind the constant, like `if (__RUM_TIMING_LIBRARY_LIST__) { … }`. With the constant defined as `false`, the bundler drops the branches and then the unused module. With the setting unset, the built output contains neither the module nor the event name. The build check (below) proves this, and the fallback, a dynamic `import()` behind the constant, is used only if it does not. The request clock needs a synchronous timestamp at call time, which is why the module is not loaded lazily.

This is why the list is parsed in the build config. A list parsed at run time (`.split`, `.includes`) cannot be folded by the bundler, so the branch and its chunk would stay in the build, loaded only when on. That is weaker: it would not be "absent from the bundle", and the build check below could not hold.

When on, the recorder is part of the first-load code, because it is statically imported; only the Faro push is loaded on demand, as Faro itself is. The recorder is small, and it exists only in a flagged build.

### What is measured

Three clocks, one event per Library load:

| Value        | From                                 | To                                             |
| ------------ | ------------------------------------ | ---------------------------------------------- |
| `request_ms` | the list request is sent             | the response is parsed and handed to the cache |
| `render_ms`  | the data is available to the Library | every row or card for it is drawn              |
| `total_ms`   | the Library route started loading    | every row or card is drawn                     |

`total_ms` is the figure comparable between app versions. The gap between `total_ms` and the other two is time spent waiting on things that are not the list (the app and sign-in loading).

"Drawn" means:

- **Card view:** all cards are in the page on the frame after the data is bound.
- **Grid view:** the grid reports its first data render. The grid draws only the rows in and near view, so "drawn" there means the rows it chose to draw, not all 50.

The request clock wraps the list's network call. Two functions make that call today: the route prefetch uses the anonymous request function, and the component's query uses the authenticated one. So the clock has to be fed from both places; there is no single shared call to wrap (see Left to the builder). A cache hit (no request this load) reports `cache: hit` and omits `request_ms`.

### The event

Sent once per Library load as a Faro measurement of type `library_list_timing`, so it appears in Loki beside the web-vitals measurements (`kind=measurement`).

- Values (numbers): `request_ms`, `render_ms`, `total_ms`, `rows`, `encoded_bytes`, `decoded_bytes`.
- Context (strings): `view` (`cards` or `grid`), `source` (`prefetch` or `component`: where the request was made), `cache` (`miss` or `hit`).
- App version, session id, browser and viewport come from Faro already.
- A value that is not available is omitted, never sent as 0 (missing is not zero). This applies to the sizes below until the API sends `Timing-Allow-Origin`.

### Response size

The browser reports `encodedBodySize` (what crossed the wire, compressed) and `decodedBodySize` for a request only when the API answers with `Timing-Allow-Origin` for the page's origin. Today it does not, which is also why Faro's existing per-request events show sizes of 0.

Separate small backend PR: send `Timing-Allow-Origin` for the same origins the API's CORS allowlist accepts. It exposes timing detail only, never data. Until it ships, the event omits the size fields. The two PRs can land in either order.

### Privacy

The event carries no search text, filter values, user identifiers, or URLs. Faro's existing scrubbing (`telemetry.ts`) still runs over everything sent.

### Reading the results

```
{service_name="perspectize-frontend", kind="measurement"} |= "type=library_list_timing"
```

Compare versions with the app version field. A single load is noisy: collect at least nine loads per version before calling a difference (the same lesson as the column-selection measurements, where five-run medians swung widely).

### Docs

- `.docs/OBSERVABILITY.md`: the new setting, how to flip it on Sevalla (change the build-time variable, redeploy the frontend), the Loki query above, and the sample-size rule.
- `frontend/CLAUDE.md`: one line under the Faro/performance notes pointing at the setting.

## Testing

- **Parsing:** unit tests for the pure parser: unset, empty, spaces, mixed case, unknown names, duplicates, and Faro not configured (every constant false).
- **Absent from the build:** a build-time check (alongside `scripts/check-first-load.mjs`) that builds with the setting unset and fails if the output contains the event name. Faro is configured in both builds (`VITE_FARO_URL` set), so only the flag differs. The same check also builds with the setting on and fails if the output does not contain it, so the check cannot pass by looking in the wrong place.
- **Event shape:** with the constant on, the values and context above; sizes omitted when unavailable; `request_ms` omitted on a cache hit.
- **Off at run time:** with the constant off, nothing is sent.
- **Drawn:** a Vitest Browser Mode test that the card-view measurement is taken after the cards are in the page, and the grid measurement after its first data render (poll for cells, not rows).
- **Resilience:** the Library renders and the list loads when Faro is missing or its push throws.

## Rollout

1. Land the frontend change with the setting unset everywhere (no behaviour change).
2. Land the `Timing-Allow-Origin` header (independent).
3. To use it: set `VITE_RUM_TIMINGS=library-list` on the Sevalla static site and redeploy the frontend; read the results; unset and redeploy when done.

## Left to the builder

- Where the request clock sits. The constraint: the prefetch (anonymous request function) and the component's query (authenticated one) must both feed it, and a cache hit must not look like a slow request. Whether that is a shared wrapper around both request functions or a record each query function writes is the builder's call.
- Where the timing record lives and how the component finds it (a module-level record keyed by the list's query key is one option).
- The grid-view hook used for "first data render", and keeping it clear of the existing grid-handle timing rules in `frontend/CLAUDE.md`.
- How the unit tests flip the build-time constants, and confirming the dead branch is dropped with a real build, not only a unit test.
- Whether the Sevalla pull-request preview builds inherit the site's build-time variables. If they do, a flipped setting also turns the timing on in previews, which is probably fine but worth knowing.
