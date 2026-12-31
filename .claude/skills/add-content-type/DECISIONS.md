# Content type decisions

What to settle in the spec before building a new content type. The [per-type surface checklist](#per-type-surface-checklist) and Decisions 1-9 are answered there; how to build the answers is in [IMPLEMENTATION.md](IMPLEMENTATION.md).

## Per-type surface checklist

Rows marked ✱ were missed on Movie (see [Movie retrospective](MOVIE_EXAMPLE.md#movie-retrospective)).

**Rule:** every row below must be answered in the type's spec before implementation starts — with an answer, or "n/a because …". An unanswered row is a blocker. The content-type designer (`tools/content-type-designer`) lists unanswered rows under "Undecided surfaces".

| Surface | Questions to answer (answer, or n/a because …) | Test that pins it |
|---|---|---|
| **Grid columns** ✱ | Per-type header label in the single-type view (e.g. "Item" becomes "Film")? Does it fit the 1212px min-width budget? Do unknown/null values sort last in both directions? Do long values truncate with a tooltip? | `grid-config` (header alias), `library-columns` / `{type}Columns` unit tests |
| **Column fields** | Which GraphQL fields on `Content` does each column read? Is each a base field (`LIBRARY_BASE`) or in the column's own `data` fragment? Is any of them viewer-scoped (`columnFragment(src, { viewerScoped: true })`, which skips the anonymous route prefetch)? | `tests/unit/fieldSelection/` coverage proxy (`libraryFragments.test.ts`) |
| **Sort** ✱ | Server sort key, or client-only (then disable it in All Items mode)? Are computed sort keys scanned so cursor pagination encodes the real value, not the zero value (which makes page 2 repeat page 1)? | Repo test paging across 2+ pages in both directions; query-count test |
| **Filters** ✱ | Per filterable column: filter kind (text / number / date / set), `ContentFilter` field(s), identical results in Loaded (client) and All Items (server) modes, URL key, chip label, index needed? Derived columns with no backend field: say "no filter" — do not ship a Loaded-only filter. | Repo condition test, resolver mapping test, `filterContentRows` parity test, `gridUrlState` round-trip, FilterChips label test |
| **Data modes** ✱ | In Loaded mode (50-row first load) does the Type filter reach the server, and does the footer total reflect it? | `library-list-request.test.ts` on the Loaded-mode request filter; test on the footer total |
| **Search** | Which fields does the search box cover for this type? Does the scope picker need new options? | `ContentSearchField` repo test + scope test (`searchScopesFor`) |
| **Details modal** ✱ | Type-specific layout; no YouTube-only controls (embed, channel link, etc.). | ContentDetailsModal test per type state |
| **Mobile card list** ✱ | Which facts replace views / likes / channel? | `LibraryCardList` component test for this type |
| **Add form** ✱ | A new type joins the existing Add Content window (`AddContentPopover`); **never a new header button or popover.** How does `detectContentType` recognise this type's input (link patterns / reference syntax)? What label does it get in the type select? Which extra fields or notices appear only for this type (e.g. attribution)? Accepted inputs, and which ones the description/placeholder names (common forms only; don't advertise niche ones such as bare ids)? Duplicate-add feedback (surface the `alreadyExisted` flag, not a silent success)? Specific error messages per failure? Does the window close on success? | `detectContentType` unit cases; `AddContentPopover` states: autodetect ("Detected: <type>"), manual select via "Change type", submit calls the type's mutation, success closes, each error, type-only notice shown only for this type |
| **Content policy** ✱ | Adult / rating gate and the exact message (Movie: NC-17 and TMDB `adult: true` are rejected with `CONTENT_NOT_ALLOWED`). | Service tests per rejected input; frontend test showing the server message |
| **Licensing / attribution** | Required attribution text, logo, API terms of use? | Details-modal attribution test |
| **Formatting edge values** ✱ | null, 0, huge ($1T, not $1000B), tiny (<1%, not 0%). | Formatter unit cases for each |
| **Rollout** | API token per environment? Deploy backend before frontend? Migration number collisions with other branches? Indexes? Evidence on a throwaway Neon branch with a recorded clip. | Checklist in the PR body; never run `make migrate-*` against the shared DB |

---

## Decision 1: How Is Content Ingested?

| Method | Example | What You Build |
|--------|---------|----------------|
| **URL + external API** | YouTube, Movie (TMDB), Book (Open Library) | Adapter client, API key config if needed, rate limiting |
| **URL + scraping** | Webpage (reads the page `<head>` once) | HTML parser adapter, less reliable metadata |
| **Manual entry** | Claim (user types the text, on its own page) | No adapter, more form fields in frontend |
| **URL only** | A bookmark (just store the link) | Minimal adapter, optional metadata enrichment |

This determines whether you need an external API adapter or just a form.

---

## Decision 2: What Metadata Does This Type Have?

Define type-specific fields and categorize them:

| Category | Examples | Storage | Needs Migration? |
|----------|----------|---------|-----------------|
| **Universal** (all types) | name, url, createdAt, updatedAt | Dedicated DB columns (already exist) | No |
| **Type-specific display** | viewCount, author, episodeNumber | Extracted from `response` JSONB at read time | No |
| **Type-specific sortable** | publishedAt, episodeNumber, rating | JSONB + SQL extraction path in `helpers.go` | No |
| **Shared across 2+ types** | e.g., "author" used by articles AND podcasts | Consider promoting to dedicated column | Yes |

**Key question**: Which fields need to be **sortable or filterable**? Each one needs its own SQL extraction path. Sorting and filtering are separate work: a sortable field needs a sort enum and rule ([Step E](IMPLEMENTATION.md#step-e-sort-rules)); a filterable field needs a `ContentFilter` field, repo condition, resolver mapping and frontend filter wiring ([Step E2](IMPLEMENTATION.md#step-e2-filters-every-filterable-column)). Record both in the checklist above.

---

## Decision 3: Does the Content Struct Need New Shared Columns?

```
Is the field unique to this content type?
├── YES → Store in response JSONB (no migration)
│
└── NO → Is it shared across 2+ content types AND frequently queried/sorted?
    ├── YES → Add a dedicated DB column (migration required; write only, never apply)
    │   Steps:
    │   1. Create migration in backend/migrations/
    │   2. Add field to domain.Content struct
    │   3. Add field to GORM ContentModel
    │   4. Update mappers (gorm_mappers.go)
    │   5. Add to schema.graphql Content type and domainToModel
    │
    └── NO → Store in response JSONB (no migration)
```

A JSONB fact that several types keep at different paths can instead be declared in `domain/content_facts.go`. User-set attributes (not fetched from a source) live in `Content.CustomFields`.

---

## Decision 4: URL Validation Rules

- What URL patterns are valid? (specific domains, path formats)
- Is a URL **required** or optional for this type?
- **Cross-type uniqueness**: the `UNIQUE(url)` constraint means the same URL can't exist as two types. Do you need to relax this? (requires migration to alter constraint)

---

## Decision 5: Frontend Form Approach

**Rule:** extend `AddContentPopover.svelte` (one input, `detectContentType` autodetect, "Change type" select, per-type fields and notices). Never add a new header button or popover for a type.

Why: one entry point for every type; header buttons don't scale as types are added.

---

## Decision 6: Table Display

- **Type column icon**: What icon represents this type? (set in the type's descriptor; YouTube has the red play button)
- **Item column thumbnail**: What image/thumbnail to show? (YouTube uses `i.ytimg.com` thumbnail)
- **New columns needed?** If the type has fields not in the current table (e.g., "Author"), see [add-grid-column](../add-grid-column/SKILL.md)

---

## Decision 7: Discover Page

Every type gets an explicit answer, even when the answer is "not on Discover". Decide:

- **Placement:** search and a feed, feed only, search only, or not on Discover. Say why: is this type usually *browsed* (it belongs on Discover) or *pasted/typed* (the Add Content card covers it)?
- **Feed:** what the page shows for this type when the search box is empty. If it is called "trending", name the number it ranks by. A source with no popularity data is "featured" or "curated", not trending.
- **Search:** in-app, or handed off to the source's own site? Hand off when the search API is scarce or costly: YouTube's `search.list` allows 100 calls a day for the whole project, so Discover opens youtube.com in a new tab and adds a pasted link directly. For in-app search: does a result carry title and image, or only an id that needs a second request per card? Which filters make sense for this type?
- **Already-in-library state:** don't build one. Give the card a `libraryItem` prop (the page's URL → library row map, `library`, supplies it) and render `LibraryStatus` (`frontend/src/lib/components/discover/`) in place of the Add button, so every type shows the same "In Library" badge with Add perspective, Compare and Go to item. Only the type-specific facts (poster, ratings, subjects) belong on the card.
- **Feed fetched from:** browser (the API must send CORS headers, and its host goes in `connect-src` in `frontend/src/app.html`) or backend (no CORS, heavy ranking work, or an undocumented feed worth caching).

Worked examples live in `tools/content-type-designer` (section 7): YouTube (search hands off to youtube.com; Trending chart served from the backend cache), Bible passage (proposed: Verse of the day only, from Bible Gateway's feed, fetched and cached by the backend), Painting (proposed: Met search + highlights ranked by Wikipedia pageviews).

---

## Decision 8: Import Preview — Enough for an Informed Decision

**Principle:** any view where someone chooses whether to bring an item into Perspectize (an import staging sheet, a bulk-add list, a Discover result, a search picker) shows **enough about each item to decide without leaving the page**. A title and a link are not enough. If the person has to open the source site to judge an item, the preview has failed.

For each type, answer these five questions with real fields and note each one's source:

| Question | YouTube video | Movie (TMDB) | Blog post (WordPress) |
|---|---|---|---|
| **What is it?** Title plus a one-line summary that skips source boilerplate | title, description's first non-promo line | title, tagline / overview | title, excerpt |
| **How big?** The time it asks of the person | length | duration (runtime) | word count / reading time |
| **How current?** | published date, age | release date | published date |
| **How well received?** Raw counts, plus one rate normalised for reach where the source's terms allow it | views, likes, comments (raw counts only: YouTube's API policy forbids metrics calculated from them, so no like rate or views/day) | TMDB score + **vote count** | comment count (`X-WP-Total` from `/wp/v2/comments?post=`; core WordPress has no views or likes) |
| **What's in it?** Full detail on demand, not in every row | description, chapters, tags | synopsis, cast, keywords | categories, tags, author |

Rules that hold for every type:

- **Missing is not zero.** A hidden or unavailable figure (YouTube likes hidden by the channel, comments turned off) shows as "hidden" or blank, never 0, and sorts last. Derived rates become n/a.
- **Say what doesn't exist.** If the source can't supply a fact people expect (YouTube dislikes since 2021; WordPress popularity without a plugin), say so once in the view rather than showing an empty column.
- **Low-sample figures are muted.** A rating from a handful of votes (Movie: `vote_count < 50`) is shown dimmer, so it isn't mistaken for a reliable one.
- **Show what's already in the library.** Items already imported are visible, marked, and unselectable, with a link to the existing content.
- **Summary in the row, full detail on click.** Long text (descriptions, synopses) is fetched lazily for the detail panel, never sent with every row ([QUERY_BUDGET.md](../../../.docs/QUERY_BUDGET.md)).
- **Counts are a snapshot.** Store when they were fetched and show "as of". The actual import re-fetches fresh metadata.
- **Decide vs all columns.** Default to the columns that answer the five questions; bookkeeping columns (IDs, source type, recency index) sit behind an "All columns" set.
- **Record the origin.** An importable type creates through the shared pipeline (`s.createContent` in `content_pipeline.go`), which sets `Content.ImportJobID`. A create that bypasses it must read `importJobIDFrom(ctx)` itself, or `importedFrom` is silently null for its rows.

Worked example: `docs/superpowers/specs/2026-10-27-youtube-channel-import-design.md` ("The decision row"), which documents each YouTube column with its API source, cost and edge cases. Any spec or preview for a new type's import or picker view includes the same table for that type.

---

## Decision 9: Source Terms and Liability

Before Decision 1, check what the source's terms let you **store**, not just fetch. A working API may still forbid it: Meta's oEmbed is "front-end views only", and its `robots.txt` and Automated Data Collection Terms ban scraping. In that case the fields are user-entered and the type has no thumbnail. Also check:

- Does the source license embedding? YouTube does; Meta doesn't.
- Does the player need a click-to-load consent gate? Any social-plugin player does.
- Which CSP hosts does the player need?

Worked example: `docs/superpowers/specs/2026-10-19-facebook-video-content-type-design.md` §2 and §6.

**A new enum value needs no migration:** `content.content_type` has no CHECK constraint.

**Probing a source from a cloud session:** shared public keys (e.g. data.gov `DEMO_KEY`) are usually already rate-limited from the cloud IP. Verify field paths with a keyless endpoint or a recorded fixture, and mark anything unprobed as "to verify" in the spec.

---

## Decisions Summary Matrix

| Decision | Options | Impact |
|----------|---------|--------|
| Ingestion method | API / scrape / manual / URL-only | Adapter complexity |
| Metadata fields | What to store and expose | JSONB structure, resolvers |
| Sortable fields | Which ones | SQL paths, backend enums, sort rules |
| Filterable fields | Which ones, and what kind | `ContentFilter` fields, repo conditions, column `filter` rules, client parity |
| Per-type surfaces | Every row of the surface checklist | Spec blockers if unanswered |
| New DB columns | Yes / No | Migration required |
| URL required | Yes / No | Validation, form design |
| Cross-type URL uniqueness | Keep / Relax | Migration to alter constraint |
| Frontend form | Which fields and notices inside Add Content | Detection, form hook, field component |
| Table display | Icon, thumbnail, new columns | Descriptor and renderer updates, see add-grid-column |
| Discover page | Search + feed / feed / search / not on Discover — with a reason | Card component, source client or backend feed job, CSP |
| Import preview | The five decision questions answered with real fields (Decision 8) | Staging columns, detail panel, lazy detail query |
| Source terms | May store / front-end only / no access (Decision 9) | Whether fields are fetched or user-entered; consent gate; launch prerequisites |
