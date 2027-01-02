# Content Type Designer

A deterministic decision form for adding a new content type to Perspectize.

Open `standalone.html` in a browser (a double-click works). Nothing is fetched,
no model is called, and the same answers always produce the same output text —
the emitted spec is pure string assembly over the form state.

`standalone.html` is generated: it is `index.html` with `dist/` bundled inline.
`index.html` itself loads `dist/main.js` as an ES module, which browsers refuse
from `file://`, so serve the folder to use it (`python3 -m http.server`, then
`http://localhost:8000`).

```bash
# Only needed if you change the TypeScript. dist/ and standalone.html are
# committed so the tool opens with no toolchain.
npm install
npm run build              # tsc → dist/, then scripts/build_standalone.mjs → standalone.html
npm run check:standalone   # exits 1 if standalone.html is behind index.html or dist/
```

## Single-type view (top of the page)

Pick any type — the TMDB family (Movie, TV show, TV season, TV episode) is
first — and the page shows what the Activity table would show with **only
that type filtered in**:

- **Suggested default columns**, in order, with the type's own header labels.
  The Type column is dropped (`hideWhenSolo`) because every row would repeat it.
  Click a column chip to try it on or off; changes are marked *what-if* and
  "Reset to suggested" undoes them.
- **Tooltips as the app would render them** — the dark CellPopover surface.
  Hover a header for its header tooltip; hover a cell for its popover; click a
  cell to pin it and try **Copy** (which copies the raw value, e.g. `167`, not
  "2h 47m"). Genres and keywords use the multi-mode checklist. A dashed footer
  in each popover shows the planner notes (source path, unit, appearance).
- **The content details view** — click a title (or "Open … details view") for
  a mock of `ContentDetailsModal` built from `src/details.ts`: media, breadcrumb,
  tiles, sections, prev/next, TMDB attribution. Tiles have tooltips too;
  **Show field sources** annotates every value with where it comes from.

- **Mobile view** — the **Viewport** toggle (Desktop / Mobile / Both) draws the
  app's mobile Library page in a phone frame at 390×844: below 860px the app
  swaps the AG Grid table for `ActivityCardList`. The whole page is drawn, not
  just the cards: header, Library title, Mine / search / search-fields row,
  "Other types" pills, the Type filter chip, the cards, the footer bar and the
  messages button. Each card has the app's 96×64 thumbnail (cropped with a play
  badge for video), the serif two-line title, the muted `·`-separated facts
  lines with the grey category chip, and the "+" (or glasses) and add-to-plan
  buttons. Tap a card's text for the details view as a full-screen sheet inside
  the phone; tap "+" to flip the card to the glasses state.

  It is a pixel copy of the real page in the default Reading Room theme, so it
  uses the app's fonts: serve the tool from the **repo root**
  (`python3 -m http.server`, then open
  `/tools/content-type-designer/index.html`) so `../../frontend/static/fonts/`
  resolves. Opened from `file://` it falls back to system fonts.

  Only **YouTube video** is drawn so far. A type is added with an entry in
  `MOBILE_CARDS` (`src/mobile-data.ts`) that turns its sample rows into cards
  (title, thumbnail rule, facts lines); the page chrome needs no change. Other
  types show a "no mobile drawing yet" note. The YouTube thumbnails are local
  placeholders shaped like `i.ytimg.com/…/hqdefault.jpg` (4:3 with letterbox
  bars), so the crop matches the app.

  `index.html?phone=<typeId>` renders only the phone's screen at the page
  origin. It exists for pixel comparison with the real app: the YouTube drawing
  was diffed against the demo-mode Library page at 390×844 (same sample rows
  served through a mocked GraphQL route) with 0.00% to 0.06% of pixels
  differing (anti-aliasing noise that varies run to run; no pixel off by more
  than 32/255, every text box within 0.5px). Rerun it with
  `scripts/compare_mobile.mjs` (its header lists the two servers it needs)
  after changing the drawing or when the app's page changes.

Types without sample rows get one placeholder row, so every type can be hovered
and opened. Output → **Single-type views** emits the columns, tooltips and
details layout for each type selected in section 4.

The TMDB design these seeds encode is written up in
`docs/superpowers/specs/2026-09-27-tmdb-content-types-design.md`.

## Why it exists

Every content decision in the codebase so far — columns, tooltips, sort rules,
enrichment — was made with YouTube in mind. Adding a second type surfaces the
questions that were never asked: what is "Channel" for a book, what is "Length"
for a claim, what does the Views column render for a purchase.

## The model

The core idea is that **grid columns are generic, and each content type *binds*
a column with its own label, unit, source and tooltip.**

```
column "creator"  ──┬── youtube    → "Channel"     (api,  response->>'channelTitle')
                    ├── book       → "Author"      (api,  response->>'author')
                    ├── purchase   → "Merchant"    (user, response->>'merchant')
                    └── claim      → "Claimant"    (user, response->>'claimant')
```

That binding is what makes mixed-type views survivable:

- **One type selected** → the header shows that type's own label ("Channel"),
  so the table reads as if it were built for that type alone.
- **Several types selected** → the header falls back to the generic label
  ("Creator"), and every selected type has something real to put in the cell.

A column is on by default according to a **visibility rule** over the selection
(`any` / `majority` / `all` of the selected types default it on), and every
column declares a **gap policy** (`em-dash`, `blank`, `substitute`,
`hide-column`) for the types that do not bind it.

## What it checks for you

Given a selection of types, the preview flags:

- **Sparse columns** — a default column populated for under half the selection.
- **Mixed units** — e.g. Length across video seconds, book pages and Bible
  passage words (BSB), which must never be sorted as one numeric axis. The
  sample table shows the policy. Sorting such a column is never blocked: rows
  are grouped by unit (`length_units`), each group is ordered within itself,
  and a divider row names each unit. A dismissible note explains the grouping
  and offers a "Show only <type>" shortcut per type. The spec emits the
  backend and frontend steps it needs; the Length two-key sort rule is
  emitted only when Length is a mixed column.
- **Mixed provenance** — a column that is fetched for some types and
  user-entered for others (Rating is the standing example).
- **Lost required fields** — a type declaring a field required and
  default-visible while the rule hides the column. This is the real design
  hole; the fix is either relaxing the field or pinning the column when that
  type is filtered in.
- **Header collisions** and **column crowding** (>10 defaults).
- **Carried fields** — a required field hidden in a mixed view is reported as
  covered, not lost, when its binding names a `carriedBy` (e.g. the episode's
  Show and No. ride in the Item subtitle).

## What a row looks like in the app

Sections 4–6 show the new type the way a user would meet it:

- **Row fill** (section 4): **Full**, **Usual** or **Minimum**. Full fills
  every field the type declares, using a hand-written complete row
  (`SAMPLE_FULL`) or labelled placeholders when a type has none. Usual shows
  the samples as recorded. Minimum keeps only required fields. Each empty cell
  shows whether it is allowed to be empty (hatched) or is required and missing
  (red).
- **Thumbnails**: the Item cell draws the thumbnail at the app's 40×32 size.
  Clicking it opens the source page, and clicking the title opens the
  mockups below. The images are embedded as data URIs by
  `scripts/build_thumbs.py`, which writes `src/thumbs.ts`, so the preview
  works offline and inside a claude.ai artifact (its CSP blocks remote
  images). Re-run it after adding a sample `img`.
- **Row details & perspective** (section 5): mockups of
  `ContentDetailsModal.svelte` and `PerspectivePopover.svelte`, built from
  the bindings, the type's `detailOnly` fields and the focused row. They follow
  the row fill state, so Minimum shows the sparsest details view.
- **Add Content card** (section 6): a live input that runs `src/detect.ts`.
  That file mirrors `frontend/src/lib/utils/detectContentType.ts` step by step
  and inserts the drafted type's link rule (section 2: hosts plus a path
  pattern) where the app would check it. The typed-Bible-reference step is an
  approximation of the app's parser.

- **Discover page** (section 7): a required decision for every type:
  search, a feed, both, or not on Discover, with a reason. It covers what the
  feed ranks by (a source with no popularity data is "featured", not
  "trending") and whether the feed is fetched by the browser or the backend.
  The spec lists a missing decision as MUST FIX. The mockup shows the type as
  a new Discover tab using its sample rows; proposed tabs have a dashed
  outline.

These are illustrations drawn with the app's colour tokens, not the real
Svelte components, so recheck them against the app when those components
change.

## Seeded types

Twenty-two deliberately dissimilar types ship as seed data, so the catalog is not
quietly YouTube-shaped:

YouTube video · Movie · Book · Blog article · Podcast episode · Music track ·
Propositional truth claim · Joke · Purchase · Another person's perspective ·
Place visit · Research paper · Bible passage · TV show · TV season · TV episode ·
Painting · Sculpture · Drawing · Print · Photograph · Food & drink

They differ on every axis that matters: API-enriched vs scraped vs manual vs
internal-reference; URL-identified vs ISBN/DOI/GUID-identified vs text-hash
identified; with and without duration, audience counts, money, and stance.

A fresh open (or **Reset form**) lands on the Food & drink seed, the type
currently being designed (see
`docs/superpowers/specs/2026-11-01-food-item-content-type-design.md`). Its sample rows
are real Open Food Facts records (fetched 2026-11-01) plus two USDA generics, and it
adds a **Nutrition** column group (Calories, Protein, Carbs, Fat, Sugars, Sodium,
Nutri-Score, NOVA, Allergens) that no other type binds.

The Painting seed (spec `docs/superpowers/specs/2026-09-26-painting-content-type-design.md`) is
filled to the Movie seed's depth from two real catalogues: five Met records
and five Europeana records (Rijksmuseum, Mauritshuis, Finnish National
Gallery, MNAC). Each binding names its path per source ("Met … | Europeana …"),
and the Europeana rows were picked for their metadata problems: an artist
name in "Surname, Given" form, a URL-encoded date, unlabelled dimensions, a
Catalan-only medium, a CC BY-NC image and a record with no Wikidata QID. The
Reuse rights column exists for this type: on Europeana, the rights statement
decides which image Perspectize may show.

Painting is one of five independent **museum types**: Painting, Sculpture,
Drawing, Print and Photograph, grouped under "Museum" in the single-type view
(`MUSEUM_TYPES`). They share sources, the rights column and a details layout
(`museumLayout` in `src/details.ts`). A Met or Europeana URL doesn't say which
type it is, so the five share one link rule (`MUSEUM_DETECT`). The Add Content
tester simulates the backend's after-fetch routing (`routedBy`) by looking the
id up in the sample rows. Each new type has 3 Met and 2 Europeana sample rows,
generated from the API JSON. Its bindings come from the `ART` table in
`src/catalog.ts`, which says what Medium, Artist and Date mean for that type.
Prints and photographs are multiples: the row is the impression, and the
Wikidata QID names the work, so it groups rows and never merges them.

The
Bible passage seed's bindings mirror `feature/bible-outbound-links`,
where every passage field is a real `content` column (`name`,
`display_title`, `verse_start_id`/`verse_end_id`) or a `bible_book` join. Fields
not written by `CreateFromPassage` yet are tagged `PLANNED (Qn)` in their
tooltip, citing the question in the bible-passage ANSWERS doc.

Types with sample rows (Bible passage ships ten, one per canonical division)
render them under the header strip in section 4. That way a column choice is
judged on real-looking cells, not just its header. Hover a header or cell for
its tooltip. Each binding can also carry a free-text **cell appearance** (font,
icon, subtitle, sort comparator), which goes into the spec next to its tooltip.

Pick any of them in section 1 to seed the form, then edit — the seeds are a
starting point, not a constraint. Loading YouTube alone reproduces the column
set the app ships today, which is the tool's sanity check.

## Output

Two deterministic documents, copyable or downloadable:

1. **Spec + checklist** — identity, ingestion, per-field decisions with storage
   and migration implications, a **Filters** table (for every chosen
   `filterable` column: filter kind from the value type, proposed
   `ContentFilter` field names, URL key, chip label, index note and the
   Loaded/All parity rule; derived columns are listed as "no filter"), the
   resolved default grid, per-type header aliases, the consistency review, an
   **Undecided surfaces** section, and an implementation checklist (including
   backend and frontend filter steps) keyed to the files in
   `.claude/skills/add-content-type/IMPLEMENTATION.md`.
   *Undecided surfaces* lists the rows of the "Per-type surface checklist" in
   that skill's `DECISIONS.md` the form cannot answer: the optional profile fields Content
   policy, Duplicate-add feedback, Add Content entry, Mobile card facts and Search fields (empty
   or "TBD" means undecided), a missing details-view attribution, a **Column
   fields** row for every chosen column with no GraphQL fields, plus rows no
   field covers (computed sort keys, data modes, add-form errors, formatting
   edge values, rollout). Each is a blocker until answered in the spec.

   **Column fields**: each binding carries the GraphQL field(s) on `Content`
   the app's column reads (`graphqlFields`, editable per column in section 3).
   The app builds the Library list query from the columns in use, so a column
   whose fields no fragment selects shows nothing. Section 3 of the spec lists
   each column's fields, marked *base* when all are in the Library base
   (`LIBRARY_BASE_FIELDS` in `src/catalog.ts`, which mirrors
   `frontend/src/lib/utils/libraryColumns/base.ts`) or *own fragment* when the
   column needs its own `data` fragment. Seeded fields cover the types the app
   ships (`APP_GRAPHQL_FIELDS`); other seeds' columns stay undecided.
2. **Column × content type matrix** — every column against every type, marking
   default-visible / available / not applicable. Useful on its own for spotting
   a column that only one type will ever fill.

## Files

| File | Purpose |
|---|---|
| `src/catalog.ts` | The 22 seeded type profiles, the generic column catalog with per-type bindings (tooltip, cell popover, appearance), and sample rows |
| `src/details.ts` | Details-view layouts per type, with a generic fallback |
| `src/model.ts` | State shape, visibility resolution (incl. what-if overrides), row fill states, gap analysis |
| `src/emit.ts` | Deterministic markdown generation (spec, matrix, single-type views) |
| `src/tip.ts` | App-style hover/pinned popovers with copy |
| `src/modal.ts` | The details-modal mock |
| `src/detect.ts` | Mirror of the app's Add Content link detection, plus the draft's rule |
| `src/thumbs.ts` | Generated inline thumbnails (`scripts/build_thumbs.py`) |
| `src/mobile-data.ts` | Mobile card data per type (`MOBILE_CARDS`), the app's count/duration formatting, the YouTube thumbnail placeholder. No DOM, so Node scripts can import it |
| `src/mobile.ts` | The mobile Library page drawing (in a shadow root, so the tool's form styles cannot leak in) |
| `src/icons.ts` | Generated Lucide icons, copied from the app's `@lucide/svelte` (`node tools/content-type-designer/scripts/build_icons.mjs`) |
| `standalone.html` | Generated single-file build (`scripts/build_standalone.mjs`, run by `npm run build`). Never hand-edit; rebuild |
| `src/main.ts` | Form rendering and localStorage persistence |
| `previews/<type>-activity.html` | Throwaway single-type previews, built by the `content-type-preview` skill (`.claude/skills/content-type-preview/`) from its `examples/<type>.spec.json`. Never hand-edit; rebuild |
