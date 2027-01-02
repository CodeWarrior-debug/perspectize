# Website and webpage classification with IAB Content Taxonomy 3.2

Status: draft <!-- drafted 2026-12-30; awaiting owner sign-off on the why and open questions before implementation planning -->

## Problem

Perspectize now supports both `WEBSITE` and `WEB_PAGE` content types, but classifying and scanning them in the Library still has clear gaps:

1. **No standardized topic or structural taxonomy.** Today a webpage can carry a Wikidata `primaryCategory` (free-form encyclopedic entity), narrow Schema.org-mapped `webPageRoles` (`BLOG_POST`, `SESSION_TRANSCRIPT`), and free-text import `labels`. A website has none of those beyond Wikidata `primaryCategory` — there is no way to see at a glance whether a site is a forum, marketplace, news outlet, reference wiki, or SaaS tool, nor what broad vertical/subtopic it covers.
2. **No `website` default column view.** Filtering the Library to `WEBSITE` currently falls back to the `general` (YouTube) column set (`Duration`, `Views`, `Likes`, `Channel`), leaving most cells blank.
3. **`WEB_PAGE` default columns omit structural and topical facets.** The current `webpage` view shows Site, Category (Wikidata), Published, and Labels, with no standardized topic hierarchy, content purpose/type, or media format columns.
4. **Long-term taxonomy durability.** Ad-hoc enums or raw strings stored inside JSON blobs rot when labels are renamed, cannot be filtered hierarchically (e.g., filtering by *Technology & Computing* to match all its subtopics), and do not scale cleanly if Perspectize later adds AI-assisted classification (Jeeves) or other content types (such as podcasts).

## Proposed outcome

Adopt the **IAB Tech Lab Content Taxonomy 3.2** ([`Content Taxonomy 3.2.tsv`](https://github.com/InteractiveAdvertisingBureau/Taxonomies/blob/develop/Content%20Taxonomies/Content%20Taxonomy%203.2.tsv)) and its companion **Descriptive Vectors** as Perspectize's standardized classification vocabulary for `WEBSITE` and `WEB_PAGE` content:

- **Clear choice among IAB taxonomies:** Use **Content Taxonomy** (Aboutness Tiers 1–4 + Descriptive Vectors: Environment/Channel, Purpose/Type, Media Format, Source). Exclude **Audience Taxonomy** (describes viewer/ad segments, not content) and **Ad Product Taxonomy** (describes advertised products, not content). Treat **Podcast** not as a separate taxonomy, since IAB v3.x models podcasts using the same Content Taxonomy topics plus the Audio/Podcast form-factor vector — meaning future podcast content types can reuse the exact same persistence layer.
- **Durable, ID-based long-term persistence:** Store a versioned local copy of the IAB taxonomy nodes in Postgres (keyed by stable IAB `Unique ID`, with denormalized `tier1`–`tier4` paths and deprecation/replacement columns for non-breaking upgrades from 3.2 draft → 3.2 final → 3.x/4.x) and attach classifications to `content` via a normalized join table with axis, ordering (`rank`), and `provenance` (human vs import vs future AI suggestion).
- **Rich, scannable display and default columns:**
  - Introduce a dedicated solo **`website` `ColumnView`** in the Library whose default columns surface key IAB values (Topic / Tier 1, Environment, Subtopic / Tier 2, Source, Format) alongside Wikidata Category.
  - Enrich the **`webpage` `ColumnView`** default columns to include high-signal IAB values (Topic, Purpose/Type, Format) alongside Site, Published, and Wikidata Category, while placing deeper tiers and secondary vectors in the column picker.
  - Show human-readable labels with full `Tier 1 › Tier 2 › Tier 3 › Tier 4` breadcrumbs and definitions in tooltips and the details modal — never raw numeric IDs.
  - Support tree-aware server-side filtering (picking a Tier 1 topic matches rows tagged with any of its Tier 2–4 descendants).

## Affected users and systems

- **Users:** Anyone saving, browsing, filtering, or comparing `WEBSITE` and `WEB_PAGE` content in the Library and details modal, plus admins staging file imports.
- **Database & Backend (Go / PostgreSQL / GraphQL):**
  - New migrations for `iab_taxonomy_nodes` (reference table seeded from pinned IAB TSVs) and `content_iab_classifications` (normalized join table on `content`).
  - Taxonomy sync/seed tooling (pinned TSV files vendored in-repo; no runtime fetches from GitHub).
  - Domain, repository (with batched dataloader to keep query budget at +1 query), content/taxonomy services, and GraphQL types/filters/mutations.
- **Frontend (SvelteKit / AG Grid / TanStack Query):**
  - New `website` entry in `ColumnView` (`grid-config.ts`, `columnLayouts.ts`) and updated `webpage` defaults.
  - New `LibraryColumn` definitions with `LibCol_*` column-driven GraphQL fragments (so views that hide IAB columns pay zero payload and zero DB lookups).
  - Searchable hierarchical IAB picker (Add dialog / Details modal), breadcrumb cell/header tooltips, and server-backed set/tree filters.
- **Glossary & Content-Type Designer:** Update `docs/glossary/content-types/GLOSSARY.md` (distinguishing IAB Topic/Vectors from Wikidata Category, Webpage Roles, and Author Labels) and `tools/content-type-designer/`.

## Constraints

- **No implementation yet:** This intent and its companion design spec capture architecture and product decisions only; no code or migrations are written until the open questions are settled and a superpowers implementation plan is created.
- **Keep existing concepts separate:** Do not replace or overload Wikidata `primaryCategory`, `webPageRoles` (`BLOG_POST`, `SESSION_TRANSCRIPT`), or imported author `labels`.
- **Missing is not zero (never guess):** Unclassified rows stay empty (`—`), never defaulted to a placeholder category. Automated/LLM suggestions (future Jeeves work) must carry explicit provenance distinct from human choices.
- **No runtime dependency on GitHub:** Taxonomy data is vendored and version-pinned in the repository, synced idempotently into Postgres. Never fetch TSVs from GitHub on user requests.
- **Column-driven field selection & query budget:** Every new Library column must declare a `LibCol_*` fragment; backend reads must batch through a per-request dataloader (+1 query when selected, 0 when unselected) and carry query-count and cache-contract tests.
- **1212px desktop grid budget & dark-backend rollout:** Default columns must fit cleanly across `xs`/`sm`/`md`/`lg` tiers; schema/migrations ship via dark-backend PRs following `.docs/MIGRATION_ROLLOUT.md` (never run `migrate up/down` against the shared Neon DB in dev).

## Open questions

Tracked in full as decisions `D1–D9` in the companion design spec ([2026-12-30-web-iab-content-taxonomy-design.md](../../docs/superpowers/specs/2026-12-30-web-iab-content-taxonomy-design.md)):

1. **Exact TSV scope:** Include both the 751-node Aboutness tree (`Content Taxonomy 3.2.tsv`) and the IAB 3.x Descriptive Vectors (Environment/Channel, Purpose/Type, Format, Source) in v1, or ship Aboutness first and vectors second?
2. **Column layout choice for Aboutness:** Show one combined "IAB Topic" column (leaf label, full Tier 1–4 breadcrumb on hover) or separate `Topic (Tier 1)` and `Subtopic (Tier 2)` default columns?
3. **Relationship with `webPageRoles`:** Keep `webPageRoles` (`BLOG_POST`, `SESSION_TRANSCRIPT`) permanently alongside IAB Purpose/Format, or map/gradually fold overlapping roles into IAB vectors?
4. **Website → Webpage inheritance:** Should adding a `WEB_PAGE` filed under an already-classified `WEBSITE` pre-fill (editable) the site's Environment/Source/Topic, display them as inherited fallback, or keep them strictly independent?
5. **Who may edit classifications on shared `content` rows:** Adder-only at add time (like `webPageRoles` D11), any signed-in user (like Wikidata `primaryCategory`), or admin/adder?
6. **Pinning the 3.2 draft:** Pin the current `develop` branch commit of `Content Taxonomy 3.2.tsv` now and sync once finalized, or start on ratified `3.1` and upgrade to `3.2` on release?

## Downstream

- Spec: [../../docs/superpowers/specs/2026-12-30-web-iab-content-taxonomy-design.md](../../docs/superpowers/specs/2026-12-30-web-iab-content-taxonomy-design.md)
- Extends:
  - [../../docs/superpowers/specs/2026-11-11-web-page-content-type-design.md](../../docs/superpowers/specs/2026-11-11-web-page-content-type-design.md)
  - [../../docs/superpowers/specs/2026-11-12-web-page-website-and-blog-import-design.md](../../docs/superpowers/specs/2026-11-12-web-page-website-and-blog-import-design.md)
- Plan(s): _not yet written (pending intent sign-off and superpowers planning pass)_
- PRs (one line each, add as they open; tick on merge):
  - [ ] _none yet_
