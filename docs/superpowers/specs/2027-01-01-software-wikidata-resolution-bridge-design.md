# Software Entity-Resolution Bridge (Wikidata → Official Website & AlternativeTo)

> ⚠️ Written without superpowers loaded — a superpowers-enabled session should review via `writing-plans` before this is executed.

**Intent:** [software-wikidata-resolution-bridge.md](../../../project-management/intents/software-wikidata-resolution-bridge.md)  
**Status:** Draft (awaiting owner confirmation on Open Questions 1–5 in the intent; unconfirmed recommended defaults are recorded there)

## 1. Property Extraction & URL Templates

All extracted identifiers are CC0 Wikidata facts rendered through deterministic, escaped URL templates:

| Property | Meaning | Output / URL Template | Verification Flag |
|---|---|---|---|
| Entity `QID` | Wikidata entity ID | `https://www.wikidata.org/wiki/<QID>` | `verified: true` |
| `enwiki` sitelink | Wikipedia article | `https://en.wikipedia.org/wiki/<escaped_title>` | `verified: true` |
| `P856` | Official website | Validated `http(s)` URL (`preferred` rank first, skip `deprecated`) | `verified: true` |
| `P9618` | AlternativeTo software ID (slug) | `https://alternativeto.net/software/<url.PathEscape(slug)>/` | `verified: true` |
| *(Fallback when `P9618` absent)* | AlternativeTo search bridge | `https://alternativeto.net/browse/search/?q=<url.QueryEscape(name)>` | `verified: false` (`kind: "alternativeto_search"`, labeled *"Search AlternativeTo"*) |
| `P1324` *(optional)* | Source code repository | Validated `http(s)` URL | `verified: true` |
| `P3418` *(optional)* | Google Play Store app ID | `https://play.google.com/store/apps/details?id=<url.QueryEscape(id)>` | `verified: true` |
| `P3861` *(optional)* | App Store app ID | `https://apps.apple.com/app/id<url.PathEscape(id)>` | `verified: true` |
| `P3597` *(optional)* | F-Droid package ID | `https://f-droid.org/packages/<url.PathEscape(id)>/` | `verified: true` |

**Rank & safety rules:**
- For multi-value claims (`P856`, `P1324`, etc.), select `preferred` rank over `normal`; always ignore `deprecated` rank statements.
- Validate every external URL (`P856`, `P1324`) allows only `http` or `https` schemes (reject `javascript:`, `data:`, etc.).
- **Compute the AlternativeTo search fallback URL on read/serialization** (when `alternativeToSlug` is empty) so template changes never require a database backfill.

## 2. Stored Shape (`content.response` JSONB — Zero Migration Required)

When stored inside `content.response` JSONB with a non-colliding canonical URL (`https://www.wikidata.org/wiki/<QID>`):

```json
{
  "schemaVersion": 1,
  "wikidataQid": "Q135622",
  "label": "Visual Studio Code",
  "description": "source-code editor developed by Microsoft",
  "wikipediaUrl": "https://en.wikipedia.org/wiki/Visual_Studio_Code",
  "officialWebsite": "https://code.visualstudio.com/",
  "identifiers": {
    "alternativeToSlug": "visual-studio-code",
    "googlePlayId": null,
    "appStoreId": null,
    "fDroidId": null
  },
  "links": [
    { "kind": "official_website", "label": "Official website", "url": "https://code.visualstudio.com/", "verified": true },
    { "kind": "alternativeto", "label": "AlternativeTo", "url": "https://alternativeto.net/software/visual-studio-code/", "verified": true },
    { "kind": "source_repo", "label": "Source code", "url": "https://github.com/microsoft/vscode", "verified": true }
  ],
  "resolvedAt": "2027-01-01T00:00:00Z"
}
```

**When a migration *would* be required:**
- Only if relaxing `content_unique_url UNIQUE(url)` to `(content_type, url)` (so `SOFTWARE` and `WEBSITE` can share `https://vendor.com/`).
- Or if introducing a normalized `content_external_links` / `wikidata_entities` table, or a GIN/expression index for QID lookups.

## 3. Verifying Software Class (`P31` / `P279` → `Q7397`)

`wbgetentities` returns **direct** `P31`/`P279` values only, not transitive `P279*` ancestors. Many real software items carry `P31` values such as:
- `Q166142` (application)
- `Q341` (free software)
- `Q189210` (web application)
- `Q620615` (mobile app)
- `Q7889` (video game)
- `Q1130645` (open-source software)
- `Q9135` (operating system)

| Strategy | Pros | Cons |
|---|---|---|
| **Option 1: Action API (`wbgetentities`) + curated subclass allowlist / 1-hop `P279` check** (+ signal from `P9618`/`P1324`/`P3418`/`P3861`/`P3597`) | Fast (batchable up to 50 QIDs/call); stays off WDQS; simple to mock in unit tests; matches existing `wikidata.Client`. | May miss obscure software subclasses not in the allowlist until added (1-hop `P279` mitigates most cases). |
| **Option 2: WDQS SPARQL (`wdt:P31/wdt:P279* wd:Q7397`)** | Exact transitive class closure; enables **reverse lookup by `P856`** official website URL. | Higher latency, stricter rate limits, occasional 504 timeouts, harder deterministic unit testing. |

*Recommended default for v1:* Start with **Option 1** (`wbgetentities` + allowlist + 1-hop check + software-identifier presence) and consider adding optional cached SPARQL reverse-lookup (`P856` → QID) in a later PR only if pasting official website URLs becomes a primary ingestion flow.

## 4. Shared Wikidata Client Synergy

This feature shares the exact same `backend/internal/adapters/wikidata/` upgrade needed by the companion **Claim Attribution & Authority Cache** ([2027-01-01-claim-wikidata-attribution-design.md](2027-01-01-claim-wikidata-attribution-design.md)):
- Separate `WikidataEntityClient` port (leaving existing `WikidataClient` untouched so ~20 `mockWikidataClient` tests keep compiling without churn)
- `wbgetentities` with `props=labels|descriptions|aliases|claims|sitelinks`
- Shared claim-rank helper (`preferred` > `normal`, ignore `deprecated`)
- `io.LimitReader` response-size cap + URL-safe error sanitization
- Bounded TTL cache + `pkg/limiter` outbound concurrency cap (documented in `.docs/CAPACITY_REGISTER.md`)

## 5. Complete File Impact Map

### Backend
| Layer | Exact Path | Action & Notes |
|---|---|---|
| Domain | `backend/internal/core/domain/content.go` | Add `ContentTypeSoftware = "SOFTWARE"` (if new type) + `SoftwareMeta` / `OutboundLink` structs. |
| Domain | `backend/internal/core/domain/wikidata.go` *(new)* | `WikidataEntity`, `WikidataSoftwareEntity`, pure URL builders (`AlternativeToURL`, `AlternativeToSearchURL`, `GooglePlayURL`, `AppStoreURL`, `FDroidURL`), `http(s)` scheme check. |
| Port (Svc) | `backend/internal/core/ports/services/wikidata_entity_client.go` *(new)* | Shared port with Claim Attribution (keeps existing `wikidata_client.go` intact). |
| Port (Svc) | `backend/internal/core/ports/services/content_service.go` | Add `CreateFromSoftware` (if new type) and/or `ResolveSoftware` / `SearchSoftware`. |
| Adapter | `backend/internal/adapters/wikidata/entities.go` + `software.go` + `testdata/` | New siblings: `wbgetentities` claims parsing, rank selector, software-class matcher, `io.LimitReader`, sanitized errors, TTL cache, `pkg/limiter`. |
| Arch Lint | `backend/.go-arch-lint.yml:74-76` | Allow `wikidata` to depend on `[domain, ports, pkg]` if using `pkg/limiter` or port types. |
| Services | `backend/internal/core/services/content_service_software.go` *(new)* + `content_pipeline.go:84-88` | Hook into `s.createContent(...)`, add `ContentServiceOption` (`WithWikidataEntityClient`), register in `refreshers` map for `UpdateSourceData`. (Do not grow `content_service.go` — ceiling 1245.) |
| Assembly | `backend/internal/assembly/externals.go:61,85,157-169` | Wire cached/rate-limited Wikidata adapter into `Externals.ContentOptions()` (+ demo fixture when `s.Demo` is true). |
| Schema | `backend/schema.graphql` | Add `SOFTWARE` to `enum ContentType` (if new type), `CreateContentFromSoftwareInput`, `software` field on `CreateContentInput @oneOf`, typed `SoftwareMeta`/`OutboundLink` on `Content`, search/resolve preview query. Run `make graphql-gen`. |
| Resolvers | `backend/internal/adapters/graphql/resolvers/content_create.go`, new `software.resolvers.go` | Wire `dispatchCreateContent` + `countCreateFields` + search/resolve resolvers. (Avoid growing `helpers.go` — ceiling 1278.) |
| Migration | `backend/migrations/` | **None required** for JSONB + Wikidata QID canonical URL. Required only if relaxing `content_unique_url` or normalizing outbound links. |

### Frontend (Following `.agents/skills/add-content-type/IMPLEMENTATION.md`)
| Area | Exact Path(s) | Notes |
|---|---|---|
| Types & Registry | `frontend/src/lib/queries/content/index.ts`, `contentTypes/descriptors/software.ts` *(new)*, `contentTypes/registry.ts`, `descriptor.ts` | Exact 1:1 mirror of backend `ContentType` (pinned by `tests/unit/contentTypes/registry.test.ts`). |
| Add Flow & Detection | `frontend/src/lib/utils/detectContentType.ts`, `utils/software.ts` *(new)*, `queries/content/useAddSoftware.ts` *(new)*, `components/addContent/{useAddContent.svelte.ts,AddContentFields.svelte,AddContentPopover.svelte}` | Note: `CLAIMED_HOSTS` blocks hosts from falling through to `WEBSITE`/`WEB_PAGE`; free text is never guessed. |
| Details & Cards | `frontend/src/lib/components/ContentDetailsModal.svelte` (branch only), new `SoftwareTiles.svelte` & `SoftwareBody.svelte` (or reusable `OutboundLinksSection.svelte`), `components/library/LibraryCardList.svelte`, `utils/libraryItemCellRenderer.ts` | Respects `ContentDetailsModal.svelte` ceiling (585 lines). Show Wikidata CC0 attribution footer + clear label distinction between verified `AlternativeTo` and fallback `Search AlternativeTo`. |
| Grid Columns | `frontend/src/lib/utils/libraryColumns/{columnsSoftware.ts,index.ts}`, `utils/grid-config.ts`, `utils/gridUrlState.ts`, `utils/softwareFormatting.ts` *(new)* | Default columns fit 1212px budget; each column declares its own `LibCol_*` fragment. |
| Discover *(if enabled)* | `frontend/src/routes/discover/+page.svelte`, `components/discover/{SoftwareSearchPanel.svelte,SoftwareCard.svelte}` | Reuses `LibraryStatus.svelte` + URL-keyed `library` map. |

### Suggested Dark-Backend PR Sequence
1. **PR 1 — Shared Wikidata entity adapter:** `WikidataEntityClient` port + `internal/adapters/wikidata/entities.go` (hardening, `io.LimitReader`, error sanitization, TTL cache, `pkg/limiter`, tests). *(Unblocks both Claim Attribution and Software Bridge.)*
2. **PR 2 — Backend software resolution (dark):** Domain types/URL builders, `content_service_software.go`, `UpdateSourceData` refresher, `schema.graphql`, resolvers, assembly/demo fixtures, unit + roundtrip tests.
3. **PR 3 — Frontend UI & `new-content-type` rollout:** Registry descriptor, Add Content flow, Details sibling components (`SoftwareTiles`/`SoftwareBody`), Library column view, Discover tab (if approved), glossary & content-type-designer updates.
