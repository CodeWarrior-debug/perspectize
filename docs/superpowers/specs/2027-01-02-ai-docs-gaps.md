# Jeeves AI Docs Population Gaps

> ⚠️ Written without superpowers loaded — a superpowers-enabled session should review via writing-plans before this is executed.

**Status:** spike / gap log — not a superpowers plan  
**Date:** 2027-01-02  
**Snapshot reviewed:** `origin/main` `ca09313d` vs. Jeeves stack `#457` → `#458` → `#459` → `#460` → `#461` → `#462` → `#464` (guide verified at `ea74656e`, 2026-11-14)

## 1. Current population model (PR #457–#464)

Jeeves's instruction set currently has two parts:

1. **Hardcoded system prompt** (`ai-tooling/jeeves/jeeves.go`, `SystemPrompt`): static rules plus an area index (`slug`, `title`, `route`, `summary`) built from `ai-tooling/appguide/guide/*.md`.
2. **Embedded app guide + eval seeds** (`ai-tooling/appguide/guide/*.md`, `ai-tooling/appguide/seeds/*.json`): populated by a manual closed loop — a fresh Sonnet writer subagent per area → deterministic lint (`go test ./appguide/...`) → an independent fresh Sonnet verifier subagent (max 3 rounds, then escalate) — per `docs/superpowers/specs/2026-09-26-app-guide-design.md` and `docs/superpowers/plans/2026-09-26-app-guide-plan.md` in `#457`.

## 2. Gap 1 — No continuous or lifecycle population mechanism

- **Lint only checks path existence and format.** `ai-tooling/appguide/lint.go` (`TestEmbeddedGuideIsClean`) validates area/entry fields, seed IDs, minimum seed counts, and `source-exists` (cited repo-relative paths exist on disk). It does **not** detect edited `Source` files, changed bold UI labels, uncovered routes, missing `navLinks`, new `ContentType` values, or `Not supported:` claims that turned false.
  - Per-PR CI drift checks and code-generated facts were explicitly deferred as "option 4" in `docs/superpowers/specs/2026-11-14-app-guide-refresh-design.md` and listed under *Future Requirements* in `.planning/v1.2-REQUIREMENTS.md` (despite `.planning/v1.2-research/PITFALLS.md` Pitfall 8 and `ARCHITECTURE.md` Pattern 5 originally recommending CI route/label drift checks).
- **Feature-shipping skills and repo rules omit the guide.** `.claude/skills/add-content-type/`, `.claude/skills/add-grid-column/`, `.claude/skills/open-pr/`, and `AGENTS.md` contain no step to populate or update `ai-tooling/appguide/`. PR `#457` adds `go test ./...` in `ai-tooling/` to `.agents/rules/self-verification.md`, which only catches deleted or renamed `Source` paths.
- **Only ongoing check is monthly, manual, and report-only.** PR `#457` adds Step 5b to `.claude/skills/monthly-maintenance/SKILL.md`, which runs `git log --oneline <Verified at sha>..origin/main -- <Source paths>` and asks the owner whether to re-run the loop. Step 5b itself notes that an empty `git log` misses changes in imported child components and backend behavior.

## 3. Gap 2 — Active drift and false denials already in `#457`

355 commits landed on `main` between `ea74656e` (2026-11-14) and `ca09313d` (2027-01-02). The restore merge (`9b1bdeb7`) updated renamed `Source` file paths in 4 files (`activity.md`, `bible.md`, `compare.md`, `perspectives.md`) to keep `source-exists` green, without re-verifying guide prose.

Because `jeeves.go` instructs the model to emit `"Perspectize doesn't support that."` whenever a feature is marked unsupported or a listed area has no entry for it, this drift produces active false denials:

- **Missing areas and routes** (deferred as "option 2" in the Nov 14 spec, plus newer pages since then):
  - `frontend/src/lib/components/Header.svelte` now has 7 `navLinks`: `Library`, `Perspectives`, `Discover`, `Compare`, `Plan`, `Declare`, `Import` (plus `/add` and `/messages` routes).
  - No guide area exists for `/plan`, `/import`, `/perspectives` (shipped in `#1027` and `#1038`–`#1047`; `perspectives.md` still says `Route: (opened as a dialog, not a page — from the Library, Discover and Plan)`), `/declare`, or `/add`.
  - `getting-started.top-nav` still lists only 5 nav links (missing `Perspectives` and `Declare`).
- **False `Not supported:` claims and trap seeds for shipped content types:**
  - `backend/schema.graphql` `enum ContentType` now has 7 values (`YOUTUBE_VIDEO`, `CLAIM`, `BIBLE_PASSAGE`, `MOVIE`, `BOOK`, `WEB_PAGE`, `WEBSITE`), and `frontend/src/lib/utils/detectContentType.ts` detects `WEBSITE` and `WEB_PAGE` (`#1022`).
  - `adding-content.md` still marks adding a claim and links to other sites (such as podcasts or articles) as `Not supported`.
  - `seeds/adding-content.json` still includes trap seeds forbidding Jeeves from claiming claims or articles can be added.
  - `activity.md` still lists only 4 content types.
- **Unfinished items inside the original 9 areas:**
  - `settings.change-theme` is still absent from `settings.md` (reserved for an owner exercise in `ai-tooling/LEARNING.md`), even though `settings.md`'s Summary mentions Customize Theme.
  - `messaging.md` hit the 3-round verifier cap on 2026-11-14; round-3 edits to `messaging.move-button` and `messaging.mute-thread` remain unverified.

## 4. Gap 3 — Non-UI instruction layers have no population design

- **Best-practice / "how to use the app well" layer:** Deferred as "option 3" in `2026-11-14-app-guide-refresh-design.md`, with no format, location, or verification plan. (`SystemPrompt` in `jeeves.go` still hardcodes `"videos and Bible passages"`.)
- **Shared "shape guide" for Jeeves and Editing Judge:** `project-management/intents/editing-judge.md` calls for one versioned repo guide covering every content type, perspective, and field with good/bad/borderline examples, and leaves where it lives and how both consumers load it as an open question — with no link to `ai-tooling/appguide/`.
- **Phase 27+ behavioral and per-page instruction sets:** Socratic refinement / anti-sycophancy prompts, confirm-to-apply write guidance (`INAPP-06`), per-page guide/tool slices (`TOOLS-01` / `INAPP-04`; `page` is currently accepted and ignored in `#459`), and `prompt.Version()` hashing (`.planning/v1.2-research/ARCHITECTURE.md` Pattern 5) are not yet designed or factored out of `jeeves.go`.
  - *Contrast:* `docs/superpowers/specs/2026-12-30-web-iab-content-taxonomy-design.md` does plan an automated source for LLM classification instructions (vendored IAB v3.2 TSV descriptions loaded into Postgres `iab_taxonomy_nodes.description`).

## 5. Gap 4 — Scaling and token cost

- Between 2026-09-26 and 2026-11-14, the 9 areas grew **+130%**: from 54 entries / 46 seeds (~34 KB, ~8.6k approximate tokens) to 84 entries / 87 seeds (~79 KB, ~19.8k approximate tokens). `activity.md` alone is 18.8 KB. Most areas required 2–3 writer/verifier rounds (`ai-tooling/AGENTS.md` → Phase 25 learnings).
- Fast-churning structured facts (routes, `navLinks`, `ContentType` enum values, Library column sets/filters/sorts/tooltips) are manually rewritten as prose instead of extracted from code.

## 6. Decisions

1. **Tag-anchored doc generation on `main`** — *status: decided.*
   - Dedicated tag namespace on `main`: `docs-NNNNNN`, starting at `docs-000001` (separate from `.github/workflows/tag-main.yml`'s per-commit `v<YYYY.MM.DD>-<sha7>` tags; lexicographically sortable; lets in-flight features land on `main` without requiring immediate doc updates).
   - Drift diffs run against `<prev-docs-tag>..<new-docs-tag>`, and guide metadata tracks the verified `docs-*` tag.
   - Between-tag prompt guardrail: reserve `"Perspectize doesn't support that."` for explicit `Not supported:` entries, and fall back to *"my guide (as of `<tag>`) doesn't cover that yet"* for unlisted features.
   - **File-path lint cadence (`source-exists`):** runs only when cutting/refreshing a `docs-*` tag (not on every PR), while guide format and JSON seed syntax checks still run on every PR. Ordinary frontend PRs won't break over old doc file paths between tags.
   - **Owner note (robustness):** this tag-cut cadence is an initial starting point; we expect to want a more robust doc-sync / drift-detection solution added soon.
2. **Agent-optimized vs. human-readable doc format** — *status: decided.*
   - **Agent-only to start** (human-facing help pages deferred / derived later from the structured docs).
   - **Format:** pick the most token- and accuracy-efficient format per section, **defaulting to Markdown tables when in doubt**:
     - Compact **Markdown tables** (code-generated where possible) for structured enumerations and facts (routes, `navLinks`, `ContentType` values, URL patterns, Library columns/sorts/filters, limits).
     - **Tight, literal, pruned task entries** (exact bold UI labels, numbered steps, explicit `Not supported:` guardrails, no narrative filler — and no cryptic fragments until eval-proven) for multi-step workflows.
     - **Finer-grained progressive disclosure** (area + entry index so Jeeves fetches a small slice rather than a ~19 KB area file).
