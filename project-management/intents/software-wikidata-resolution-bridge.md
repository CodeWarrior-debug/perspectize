# Wikidata software entity-resolution bridge (official websites & AlternativeTo)

Status: draft <!-- drafted 2027-01-01; awaiting owner sign-off on open questions before implementing -->

## Problem

Perspectize currently defines 7 `content_type` values (`YOUTUBE_VIDEO`, `CLAIM`, `BIBLE_PASSAGE`, `MOVIE`, `BOOK`, `WEB_PAGE`, `WEBSITE`). There is no structured model for **software / apps / developer tools** as entities, nor any bridge connecting software items to their official websites and third-party review/alternative directories such as AlternativeTo:

- `WEBSITE` rows store only a normalized root host URL (`https://<host>/`) plus an optional topical Wikidata `primaryCategory` (and proposed IAB taxonomy in [web-iab-content-taxonomy.md](web-iab-content-taxonomy.md)).
- `tools/content-type-designer/src/catalog.ts` has no `software`, `app`, or `product` entry (`purchase` is explicitly *"the transaction, not the product page"*).
- `FEATURE_BACKLOG.md`, `GLOSSARY-MAP.md`, and existing specs have zero references to AlternativeTo or software directory links.

## Proposed outcome

Use **Wikidata** as an entity-resolution bridge for software (`instance of` / `subclass of` → `Q7397` *software*) to extract structured outbound reference links and canonical identifiers:

- `P9618` (AlternativeTo software ID/slug) → `https://alternativeto.net/software/<slug>/`
- `P856` (Official website) → validated `http(s)` URL
- Optional directory & repo identifiers:
  - `P1324` (source code repository URL)
  - `P3418` (Google Play Store app ID)
  - `P3861` (App Store app ID)
  - `P3597` (F-Droid package ID)
- `enwiki` sitelink → Wikipedia URL (matching the existing `categories` convention)

Treat all extracted directory links strictly as **structured outbound reference links and canonical identifiers** — never scrape or store AlternativeTo user review text or ratings. When `P9618` is absent (common for newer/indie software), gracefully fall back to AlternativeTo's search URL (`https://alternativeto.net/browse/search/?q=<encoded_name>`), labeled honestly as a search link (`verified: false`).

## Affected users and systems

- **Users:** People adding, browsing, comparing, or writing perspectives on software/tools in Library, Details Modal, Add Content, and (optionally) Discover.
- **Backend (Go / GraphQL):**
  - `backend/internal/adapters/wikidata/` (shared `wbgetentities` claims upgrade with the Claim Attribution spec).
  - `ContentService` ingestion (`createContent` pipeline) & `UpdateSourceData` refreshers map.
  - `backend/internal/assembly/externals.go` (wiring + demo fixtures + limiter).
  - `backend/schema.graphql` + resolvers (`content_create.go`, new `software.resolvers.go`).
  - Zero DB migration required if stored in `content.response` JSONB with a non-colliding canonical URL (see Open Questions 1 & 2).
- **Frontend (SvelteKit):**
  - `contentTypes/registry.ts` & descriptor (`descriptors/software.ts` if adding `SOFTWARE`).
  - `detectContentType.ts` / `AddContentPopover.svelte` / `/add`.
  - `ContentDetailsModal.svelte` (branch only — new sibling `SoftwareTiles.svelte` / `SoftwareBody.svelte` or reusable `OutboundLinksSection.svelte` respecting `frontend/.size-ceilings.txt`).
  - Library columns (`libraryColumns/`, `grid-config.ts`, 1212px desktop width budget) and optional Discover tab.
- **Docs & Designer:** `docs/glossary/content-types/GLOSSARY.md` and `tools/content-type-designer/src/catalog.ts` (if introducing `SOFTWARE`).

## Constraints

- **Zero scraping of AlternativeTo:** Only Wikidata CC0 identifiers (`P9618`, etc.) and deterministic URL templates are persisted (satisfies `.agents/skills/add-content-type/DECISIONS.md` Decision 9).
- **Global `UNIQUE(url)` constraint on `public.content`:** `content_unique_url UNIQUE(url)` spans ALL content types. Two different content types cannot share the same canonical URL without migrating that constraint (and updating `GetOrCreateByURL` + Discover's URL-keyed `library` map).
- **Keep concepts distinct:** Entity identity (this item *is* `Q135622` Visual Studio Code, carrying `P856`/`P9618` outbound links) must stay separate from `primary_category_id` (what topic/category the item belongs to, e.g. `Q131212` text editor) and from proposed IAB taxonomy classifications.
- **URL safety:** Validate `http`/`https` schemes and escape slugs/queries (`url.PathEscape` / `url.QueryEscape`); mirror `BookBody.svelte`'s `safeRelatedWorks` guard client-side.
- **Rate limiting & caching:** Backend `wikidata.Client` currently has no response cache or outbound concurrency limiter. Add bounded TTL caching and `pkg/limiter` per `.docs/CAPACITY_TESTING.md` / `.docs/CAPACITY_REGISTER.md`.
- **File-size ceilings:** Respect both `backend/.size-ceilings.txt` and `frontend/.size-ceilings.txt` (notably `ContentDetailsModal.svelte` at 585 lines — new type UI goes in sibling components).
- **Rollout:** Dark-backend rollout first; apply `new-content-type` PR label if adding `SOFTWARE`.

## Open questions

> *Note: Recommended defaults below are **unconfirmed** proposals — recorded strictly to capture intent and a possible approach for later review. Nothing is scheduled for implementation.*

1. **Modeling choice: `SOFTWARE` content type vs. enriching `WEBSITE` vs. hybrid?**
   - **Dedicated `SOFTWARE` type:** Cleanly covers CLI tools, mobile apps, OSes, libraries, and desktop software with no single canonical website; gets its own Library columns, Discover search, and Details layout.
   - **Enriching `WEBSITE`:** Avoids duplicate rows when a user already saved `https://obsidian.md/` as a `WEBSITE` (e.g., parent of `WEB_PAGE` docs/blog posts), complementing `web-iab-content-taxonomy.md`.
   - **Hybrid bridge:** A `SOFTWARE` row keyed on `https://www.wikidata.org/wiki/<QID>` coexists with a `WEBSITE` row keyed on `https://host/` without colliding on `UNIQUE(url)`, and can link to/reference it.
   - **Recommended default:** Dedicated `SOFTWARE` content type keyed on `https://www.wikidata.org/wiki/<QID>` (coexists cleanly with `WEBSITE` under `UNIQUE(url)`, survives domain rebrands, covers CLI/mobile/OS/library software without a single website, and surfaces `P856` as the verified official website link).
2. **Canonical URL & `UNIQUE(url)` rule (`add-content-type` Decision 4):**
   - Keying `SOFTWARE` on `https://www.wikidata.org/wiki/<QID>` guarantees zero collision with `WEBSITE`/`WEB_PAGE`, survives domain rebrands, and mirrors TMDB (`themoviedb.org/movie/<id>`) and Open Library (`openlibrary.org/works/<id>`).
   - Keying on `P856` official website collides with existing `WEBSITE` rows unless `content_unique_url` is migrated to `(content_type, url)`.
   - Also decide how to handle **indie/new software absent from Wikidata** (stay as `WEBSITE`, or allow manual entry + AlternativeTo search fallback?).
   - **Recommended default:** `https://www.wikidata.org/wiki/<QID>` (matches TMDB/Open Library external-authority URLs; zero migration needed on `content_unique_url`). Indie/new software absent from Wikidata stays as `WEBSITE` in v1 (optionally offering the *"Search AlternativeTo"* fallback link on software-classified websites later) rather than weakening `SOFTWARE`'s identity key.
3. **Ingestion & disambiguation UX (Decisions 1, 5, 7, 8):**
   - Paste Wikidata URL/QID or AlternativeTo URL (`alternativeto.net/software/<slug>/`)?
   - Name search inside Add Content (after selecting Software) and/or Discover? (Note `detectContentType.ts:100` deliberately never guesses free text.)
   - Reverse lookup from a pasted official website URL via `P856`?
   - **Recommended default:** Paste a Wikidata URL/QID in Add Content + name search when Software is selected (with candidate preview to disambiguate); keep `detectContentType.ts` free of free-text guessing and defer `P856` reverse lookup.
4. **Wikidata class verification (`P31` / `P279*` `Q7397`):**
   - **Action API (`wbgetentities`) + curated subclass allowlist / 1-hop `P279` check:** fast, deterministic, easy to mock, stays off WDQS.
   - **SPARQL (`query.wikidata.org/sparql`):** exact transitive closure `wdt:P31/wdt:P279* wd:Q7397` + `P856` reverse lookup, but higher latency, stricter rate limits, and harder offline testing.
   - **Recommended default:** Action API (`wbgetentities`) + curated software-subclass allowlist + 1-hop `P279` check (+ software-ID signal from `P9618`/`P1324`/`P3418`/`P3861`/`P3597`) for v1; avoid WDQS SPARQL latency and rate limits initially.
5. **Library & Discover surface scope (Decisions 7 & 8):**
   - Solo `software` `ColumnView` defaults within the 1212px budget.
   - Whether `software` gets a Discover tab (in-app Wikidata search / curated feed / hand-off) or "not on Discover" initially.
   - **Recommended default:** Solo `software` `ColumnView` (within 1212px budget) + outbound links section in `SoftwareBody.svelte` (clearly distinguishing verified *AlternativeTo* vs. fallback *Search AlternativeTo*); defer a dedicated Discover tab to a follow-up PR (or add lightweight Wikidata search modeled on Books once validated).

## Downstream

- Spec: [../../docs/superpowers/specs/2027-01-01-software-wikidata-resolution-bridge-design.md](../../docs/superpowers/specs/2027-01-01-software-wikidata-resolution-bridge-design.md)
- Related intents/specs:
  - [../../docs/superpowers/specs/2026-11-11-web-page-content-type-design.md](../../docs/superpowers/specs/2026-11-11-web-page-content-type-design.md)
  - [../../docs/superpowers/specs/2026-11-12-web-page-website-and-blog-import-design.md](../../docs/superpowers/specs/2026-11-12-web-page-website-and-blog-import-design.md)
  - [web-iab-content-taxonomy.md](web-iab-content-taxonomy.md)
- Plan(s): _not yet written (pending intent sign-off and superpowers planning pass)_
- PRs:
  - [ ] _none yet_
