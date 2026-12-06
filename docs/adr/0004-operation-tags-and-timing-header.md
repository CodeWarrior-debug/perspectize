# 0004: GraphQL requests carry an operation tag, and the API sends Timing-Allow-Origin

**Status:** Accepted · **Date:** 2026-12-06

## Context

Browser performance data (Faro) saw every API request as a call to the same `/graphql` address, so the Library list could not be told apart from other requests. The browser also withheld response sizes (they read as 0) because the API did not send `Timing-Allow-Origin`. The Library timing measurement ([spec](../superpowers/specs/2026-12-06-library-timing-flag-design.md)) needs both fixes, and they are useful to every request, not only to that measurement, so they are not behind its build setting.

## Decision

- **The tag and the header are permanent, not behind the timing setting.** Only the Library timing event is behind `VITE_RUM_TIMINGS`. The operation tag and `Timing-Allow-Origin` ship on every build.
- **The tag is a query parameter, `?op=<OperationName>`, on the GraphQL endpoint URL.** It is not a path suffix (that would need a backend route), not a header (headers never reach Faro's resource events), and not a `performance.mark` (that needs code at each call). The backend ignores query strings on `/graphql`, so the endpoint's behaviour does not change; the cost is in CORS preflights (see Consequences).
- **Tagging happens once, in a `fetch` wrapper** given to the GraphQL client. It reads the operation name from the request body and calls `globalThis.fetch` at call time, so every request path (authenticated, anonymous, direct) is tagged without per-query code, and Faro's patched `fetch` still sees the request.
- **Faro's URL scrubbing keeps exactly one thing:** `op=<name>` on a URL whose path ends with the GraphQL endpoint's path. The name must match the backend's operation-name pattern. Everything else is still stripped, so search text, filters, tokens and page URLs stay out of telemetry.
- **The API sends `Timing-Allow-Origin` for the same origins its CORS allowlist accepts.** A small middleware sits directly after CORS and before the rate limiter, so a rate-limited (429) response is still readable by the page, as CORS already allows. It exposes timing detail only, never data.

## Consequences

- Every GraphQL request is identifiable by operation name in Faro's resource events, permanently. The tag is a name only: no variables, no user data.
- Every GraphQL call is a non-simple request (a JSON body and `X-Client-*` headers), so the browser preflights it, and the preflight cache is keyed by URL: each distinct `?op=` pays its own OPTIONS round trip the first time it is used in each five-minute window (the API's CORS `MaxAge` is 300 seconds), for every user, in every build. Before the tag, one cached preflight for `/graphql` covered every operation.
- Raising the API's CORS `MaxAge` would cut that cost (Chrome caps it at 7200 seconds). That is the owner's call and is not part of this change.
- Response sizes are reported for the page's origin once the header is live. Until then, the browser reports 0 and the size fields in timing events are omitted rather than sent as 0.
- The API's allowlist governs two things: CORS and timing headers. Both change together.
- The scrubbing rule is narrow on purpose. Any new telemetry that needs a URL parameter has to change the rule and this record.

## Revisit when

- The tag could carry anything other than an operation name (a user identifier, a feature flag, a search term). That needs a new decision and a privacy review, because the tag is sent on every request and Faro keeps it.
- Faro or the browser changes how resource-timing sizes are exposed, or the API's CORS allowlist stops being the right set for timing headers.
