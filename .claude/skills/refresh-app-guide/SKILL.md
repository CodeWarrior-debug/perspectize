---
name: refresh-app-guide
description: Use when preparing, cutting, or refreshing the in-app AI assistant's agent-only app guide against a docs-NNNNNN tag on main (surface triage, code-extracted fact tables, closed writer-verifier loop, and Tier 1-3 verification). Not for developer docs, monthly drift reporting alone (monthly-maintenance), or human-facing help pages.
---

# Refresh app guide

Prepares and refreshes the in-app AI assistant's agent-only app guide (`ai-tooling/appguide/`, once PR `#457` merges) against an annotated `docs-NNNNNN` tag on `main`. Use product vocabulary from [GLOSSARY-MAP.md](../../../GLOSSARY-MAP.md).

This tag-anchored cadence is an initial starting point; a more robust automated doc-sync and drift-detection solution is expected soon (tracked in `docs/superpowers/specs/2027-01-02-ai-docs-gaps.md`, PR `#1069`).

## Hard rules

- **Signed-in end users only** (for the in-app assistant and WebMCP). Never write for developers. Exclude guest landing, sign-in/sign-up/Clerk UI, internal URL query parameter names (for example `f.*` or `?demo_as=`), component or feature-flag names (`VITE_*`), admin-only controls (`me.isAdmin`, `INTERNAL_COLUMNS`, admin import approvals, file staging, label uploads, or 5,000-row limits), and dark-backend GraphQL operations with zero live UI callers. Omit the redundant `**Sign-in required:** yes` line.
- **Anchor to an exact `docs-NNNNNN` tag on `main`.** This namespace is independent of `.github/workflows/tag-main.yml`'s per-commit `v<YYYY.MM.DD>-<sha7>` tags (started with `docs-000001` at `ca09313`). Never author or verify against floating local `main` or an unmerged branch.
- **Between-tag truthfulness.** Reserve `"Perspectize doesn't support that."` strictly for explicit, code-verified `**Not supported:**` guardrails. Unlisted or ignored features fall back to *"my guide (as of `<tag>`) doesn't cover that yet."* Never write trap seeds (`must_not_claim`) for shipped, volatile, or ignored surfaces.
- **Lint cadence.** Guide format and JSON seed syntax/reference checks run on every PR. `source-exists` file-path lint runs **only when cutting or refreshing a `docs-*` tag** so routine frontend renames do not break unrelated PRs between cuts.
- **Stable entry IDs.** Never rename a published `<slug>.<task>` ID unless its feature is removed (evals pin IDs).
- **Repo safety rules.** Run one shell command per Bash call (no `&&`; [hard-rules.md](../../../.agents/rules/hard-rules.md)). Never read `.env*`, never run migrations, and never run write operations during live browser spot-checks without explicit owner OK.

## 1. Anchor tag and drift window

List existing doc tags (run each command in its own Bash call):

```sh
git fetch origin --tags
```

```sh
git tag -l 'docs-*' --sort=-v:refname
```

To cut a new annotated tag on a green `origin/main` commit (after confirming the target SHA with the owner):

```sh
git tag -a docs-NNNNNN <sha> -m "Anchor commit on main for AI docs cut N"
```

```sh
git push origin refs/tags/docs-NNNNNN
```

Measure the drift window since the previous cut (skip for the initial `docs-000001` baseline):

```sh
git log --oneline <prev-docs-tag>..<target-docs-tag>
```

Check per-area file drift and all frontend routes at `<target-docs-tag>`:

```sh
git log --oneline <prev-docs-tag>..<target-docs-tag> -- <Source paths>
```

```sh
git ls-tree -r --name-only <target-docs-tag> -- frontend/src/routes/
```

Work in a numbered worktree slot (`.claude/worktrees/1`–`5`; [WORKTREES.md](../../../.docs/WORKTREES.md)) reading strictly from `<target-docs-tag>` (via a checkout at the tag or `git show <target-docs-tag>:<path>`).

**Done when:** `<target-docs-tag>` exists on `origin`, the drift window (or initial baseline) is recorded, and all code reads target `<target-docs-tag>`.

## 2. Surface triage

Inspect `<target-docs-tag>` with this checklist before writing any prose:

| Signal | Where to inspect | Default triage effect |
|---|---|---|
| `PRELIMINARY` / beta / coming-soon badges | `git grep -n -i 'preliminary\|beta\|experimental\|coming soon' frontend/src/routes/ frontend/src/lib/components/` | **Partial-with-caveats** or **Ignore** (owner call) |
| `VITE_*` build-time feature flags | `git grep -n 'VITE_' frontend/src/` | **Ignore** unless confirmed enabled in production |
| Admin-only gates | `git grep -n 'isAdmin' frontend/src/` and `frontend/src/lib/utils/libraryColumns/columnsInternal.ts` (`INTERNAL_COLUMNS`) | Always **Ignore** |
| Hardcoded `null` feature constants | `git grep -n 'const .*= null' frontend/src/lib/utils/` (for example `IOS_SHORTCUT_URL` in `shortcutLink.ts`) | Always **Ignore** (unshipped affordance) |
| Open redesign or fix PRs | `gh pr list --state open --json number,title,labels` | Flag affected surface for owner call (**Partial-with-caveats** vs. **Ignore**) |
| Approved-for-removal / deprecation specs | Recent files in `docs/superpowers/specs/` and `docs/adr/` (for example `2026-11-29-claim-fields-and-edit-lock-design.md`) | Omit deprecated controls; do not seed traps on them |
| Dark-backend GraphQL ops | Compare `backend/schema.graphql` operations against callers in `frontend/src/lib/queries/` | 0 live UI callers → always **Ignore** |
| Mobile (`390px`) vs. desktop (`1280px`) gaps | Card views (`LibraryCardList.svelte`, `PerspectivesListCards.svelte`) vs. AG Grid | Document mobile limitations as caveats on **Stable** / **Partial** surfaces |
| Server (`All Items`) vs. client (`Loaded`) parity | `git grep -n 'clientOnly' frontend/src/lib/utils/libraryColumns/` and `CLIENT_ONLY_SORT_COLS` in `libraryColumns/index.ts` | State exact mode caveat; never claim `All Items` support for `clientOnly` columns |

Classify every route, dialog, and feature into one bucket:

- **Stable:** Document fully (structured tables + task entries + eval seeds).
- **Partial-with-caveats:** Document only the live, non-deprecated user-facing slice with explicit mode, viewport, or scope caveats in `**Notes:**` or `**Not supported:**`. Do not add trap seeds for volatile or soon-to-change controls.
- **Ignore:** Omit from guide areas and eval seeds completely. Do **not** add `**Not supported:**` lines for deferred, in-flight, admin, or excluded surfaces — let the between-tag *"doesn't cover that yet"* fallback cover them. Record the reason in the Scope Matrix so the next cut re-evaluates it.

### Scope Matrix (`docs-000001` baseline, `ca09313`)

Update this matrix at each tag cut before starting Step 3.

| Surface | Bucket | Scope / caveats |
|---|---|---|
| Top nav & account-menu orientation | **Stable** | Map top nav tabs, `+ Add Content`, Settings gear, avatar menu (account and sign-out live there, not Settings), and floating Messages button. |
| Settings (`General`, `Fonts`, `Send Feedback`) | **Stable** | `General` → `Restart onboarding`; `Fonts` (3 slots, 6 pairings, Google Fonts search/filters, `Peek`, device-local); `Send Feedback` (GitHub issue templates). |
| `+ Add Content` header popover/dialog | **Stable** | All 6 addable types (`YouTube`, `Movie` TMDB/IMDb, `Book` Open Library, `Bible passage`, `Webpage`, `Website`); note Claims live on `/declare`. |
| Library desktop core + Export/Print | **Stable** | Grid navigation, URL-synced filters/sorts, `Mine`, `TypePills`, Column Picker (excluding admin `Internal` columns), cell hover popovers, CSV/TSV/`Print as seen`/`Print as list` (desktop-only; visible columns and current page/loaded rows only). |
| Mature content types (`YOUTUBE_VIDEO`, `MOVIE`, `BOOK`, `BIBLE_PASSAGE` details & interlinear) | **Stable** | YouTube 28-day stats expiry/refresh + 6h cooldown; Movie Cast filter & TMDB refresh; Book Open Library refresh (note Loaded-only sorts & title-only search); Bible BSB 30/150-verse caps, links/commentaries, verse jump, set-once title, Greek/Hebrew interlinear. |
| Perspectives workspace (`/perspectives`) | **Stable** | Both tabs (`Ratings Rollup by Item`, `Every Rating Breakout`), 6 aggregators, `Contested` flag, `Measures & Filters`, drill-down, read-only viewing of others' perspectives, mobile cards, Export/Print (optional measures added on Rollup; Export/Loaded/`>3` tiles desktop-only). |
| Compare (`/compare`) | **Stable** | 2+ perspective picker (40-item cap), `Overall` alignment %, dumbbell table, sort/swap, feelings, reviews, shareable links (100-perspective cap). |
| Discover (`/discover`) | **Stable** | YouTube (US Trending, inline player, search opens youtube.com, paste link), Movies (TMDB search/trending/paste link), Books (Open Library search/trending/ISBN; pasted URLs not handled in Discover search), `In Library` actions (100-item detection cap). |
| Messaging floating widget core | **Stable** | Draggable FAB, unread badge, chat view, presence dots, typing indicator, latest-message read receipts, auto-linkify internal links, idle pause. |
| Perspective Editor (`PerspectivePopover`) | **Partial-with-caveats** | Document capabilities and rules only (thumbs, 0–10 ratings, custom fields, Feel Wheel up to 10 feelings, rich-text review + local drafts, `Private` toggle, delete, read-only view); defer layout steps until PRs `#1056`/`#1062` merge. |
| Declare / Claims (`/declare`) | **Partial-with-caveats** | Brief evolving summary (declare statement, public/private, edit, delete / `"Keep as anonymous"` when others engage, rating claims in Library/Perspectives/Compare). **Omit** `Effective date` and `Evaluate by` (approved for removal in `2026-11-29-claim-fields-and-edit-lock-design.md`) and unshipped context/related/edit-lock/attribution work (`#1001`). |
| Bulk Import (`/import`, `/import/[id]`) | **Partial-with-caveats** | Brief `Preliminary` & desktop-only summary for standard users (requesting YouTube channels and TMDB filmographies, filtering/selecting up to 1,000 rows, `"Don't import"`, detail panel). Omit all admin controls. |
| Plan (`/plan`) | **Partial-with-caveats** | Document core todos, lists, `Add to plan`, and Done prompt with caveats: 100-item cap with no pagination, no Delete Todo button (use `Dropped`), no search/filters/export/print, desktop-only drag-reorder, own plan only, free-text todos cannot be linked to content after creation, mobile card omissions. |
| Library parity gaps & newer types | **Partial-with-caveats** | Mobile cards (`<860px`) lack column filters/picker/export/category edit/charts; Loaded mode still runs search/type/user server-side (50-row cap); non-Title search scopes and server `tags`/`description` filters are YouTube-only; `webSite`/`webPublished`/`webAuthor` filters client-only until `#1057`; `webSite`/`effectiveDate`/`evaluateBy` sorts Loaded-only; Column Charts opt-in, desktop + Loaded + Movie/Book only; Category picker desktop-only, replace-only; `WEB_PAGE` (no refresh, 2 fixed non-editable roles); `WEBSITE` (no refresh, generic columns, 50-page site cap); `BIBLE_PASSAGE` table view uses YouTube columns. |
| Settings → `Customize Theme` | **Partial-with-caveats** | Document theme switching, 8-token customizer, saving, and CSS export (device-local). **Skip enumerating the 27 churning presets.** |
| Onboarding Coach | **Partial-with-caveats** | Document 2-step walkthrough and Settings restart; note Step 1 is YouTube-only (`AddVideoDialog`). |
| Messaging edge gaps | **Partial-with-caveats** | Caveat hover-only edit/delete/mute (touch gap), single-click delete, mute currently sets flag/icon without silencing unread badge, no custom thread title or post-create add/leave UI, and `/messages` fallback route is unlinked in nav with no mobile back button. |
| Quick-add route (`/add`), Chrome extension, iOS Shortcut, Settings → `Contribute`, admin-only UI/mutations, guest/sign-in/Clerk UI, dormant/orphaned UI, dev/demo/telemetry internals, dark-backend ops, unmerged PRs/intents | **Ignore** | Excluded for `docs-000001`. Re-evaluate `/add` once the Chrome extension or iOS Shortcut ships, and `Contribute` if enabled in production. |

**Done when:** every route, modal, and flagged feature has a recorded bucket in the Scope Matrix with no unresolved items for `<target-docs-tag>`.

## 3. Authoring format (agent-only)

Human-facing help pages are deferred and will be derived later. Write strictly for assistant / WebMCP accuracy and token efficiency.

### Structured facts → compact Markdown tables (code-extracted where possible)

Default to compact Markdown tables for enumerations and reference facts instead of prose:

| Reference table | Single source of truth in code |
|---|---|
| Navigation & routes | `navLinks` in `frontend/src/lib/components/Header.svelte` + in-scope `frontend/src/routes/**/+page.svelte` |
| Content types & detection | `enum ContentType` in `backend/schema.graphql`, `frontend/src/lib/contentTypes/registry.ts` + `descriptors/`, `frontend/src/lib/utils/detectContentType.ts` |
| Library columns, default visibility, sorts, filters, search scopes | `LIBRARY_COLUMNS`, `GRID_ORDER`, `CLIENT_ONLY_SORT_COLS` in `frontend/src/lib/utils/libraryColumns/index.ts` (exclude `INTERNAL_COLUMNS`) |
| User-facing limits & caps | [CAPACITY_REGISTER.md](../../../.docs/CAPACITY_REGISTER.md) + non-admin frontend constants (for example `SELECTION_LIMIT` in `frontend/src/lib/utils/import-sheet.ts`, `MAX_GATHER_ALL_COLUMNS` in `frontend/src/lib/components/perspectives/MeasuresPickerDialog.svelte`) |

### Step-by-step workflows → tight, literal, pruned task entries

```markdown
# Compare Perspectives

**Route:** /compare
**Tag:** docs-000001
**Summary:** Compare two perspectives on the same content side by side.

## compare.pick-two
**Task:** Compare two perspectives on the same content
**Where:** Compare → picker row
**Steps:**
1. Open **Compare** from the top navigation bar.
2. Choose a perspective in each picker.
**Not supported:** Comparing more than two perspectives at once.
**Notes:** Optional short caveat (for example mobile layout or Loaded-only mode).
**Source:** `frontend/src/routes/compare/+page.svelte`, `frontend/src/lib/components/ComparePickerRow.svelte`
```

- **Pruned, not fragmented:** write full, plain-English sentences in second person, present tense. Give each fact one home; cut narrative filler and default instructions. Do not use caveman fragments until a live eval A/B proves them.
- **Exact bold UI labels:** quote labels verbatim from code. If a label is dynamic or unresolvable statically, describe the control by position instead of guessing. Drop position words (`above`/`below`/`under`) unless needed, and verify any kept position word against markup order.
- **Finer-grained progressive disclosure:** keep an area + entry index (and standalone reference tables) so `read_guide` / WebMCP fetches small slices rather than ~19 KB area files. If an area exceeds ~8–10 KB or ~12 entries (or ~1/3 of writer context), split it or extract its lookup tables.
- **Eval seeds (`ai-tooling/appguide/seeds/<slug>.json`):** 3–5 per area, including at least one trap (`must_not_claim`) backed by an explicit `**Not supported:**` guardrail. Search the **entire** frontend (including Settings) before writing any `**Not supported:**` line or trap seed.

**Done when:** structured fact tables are extracted from `<target-docs-tag>` code, area files and seeds follow the format above, and no entry contains developer internals or `Sign-in required`.

## 4. Verification (3-tier model)

### Tier 1 — Code-first closed loop (Required; cloud or local)

Run per area against the exact `<target-docs-tag>` tree:

1. **Writer:** dispatch a fresh subagent per area (up to 3 in parallel; <= 1/3 context ceiling). It reads only `<target-docs-tag>` code + the Scope Matrix, writes the area file, any extracted tables, and `seeds/<slug>.json`, and returns a <= 200-word summary (or a split proposal if the area is too large).
2. **Deterministic lint (controller):** run format and seed lint in `ai-tooling/` (`go test ./appguide/...`) **plus** the tag-cut `source-exists` path check against the `<target-docs-tag>` repo root. Fix all lint problems before invoking the verifier.
3. **Independent verifier:** dispatch a fresh subagent per round. Give it **only** the area file, its seed file, and read access to `<target-docs-tag>` code — never writer reasoning. It checks every route, `Where:`, step, exact bold label, position word, `Not supported:` claim (searching the whole frontend), and seed against source code and frontend unit tests, citing `path:line` for each pass and concrete defects for each fail.
4. **Loop cap:** max **3** writer↔verifier rounds per area. If round 3 still has open disagreements, stop and escalate them to the owner — never mark the area verified silently.
5. **Known failure modes to audit specifically:** position words contradicting DOM order; false `Not supported:` when another page or Settings owns the feature; dynamic/Clerk labels guessed from prose; UI copy contradicting actual code behavior or timers; leaked admin/internal details.

**Done when:** lint (including `source-exists`) reports 0 problems and every in-scope area passes verification with 0 open failures (or remaining disagreements are escalated to the owner).

### Tier 2 — Demo stack browser confirmation (Recommended; anywhere with Docker + Playwright)

Build and start the Demo Mode stack from the exact `<target-docs-tag>` checkout ([DEMO_MODE.md](../../../.docs/DEMO_MODE.md)):

```sh
make demo-up
```

Serves `http://localhost:4173` (API `:8081`). In a cloud sandbox, point Playwright at the preinstalled Chromium: `PW_CHROMIUM_PATH=$(ls -d /opt/pw-browsers/chromium-*/chrome-linux*/chrome | head -1)`.

Check rendered UI across seeded personas (`?demo_as=<key>`) at **desktop (`1280px`)** and **mobile (`390px`)**:

| Persona | Role | What to verify |
|---|---|---|
| `alice` | DEFAULT | Populated Library, perspectives (including private), public claim, messaging thread, rendered labels, layout/position order, desktop vs. mobile gaps |
| `ben` | DEFAULT | Compare conflict view, Messaging thread with Alice |
| `newbie` | DEFAULT | Empty states and onboarding coach |
| `carmen` | ADMIN | **Negative check only:** confirm admin-only controls (`INTERNAL_COLUMNS`, admin import actions/limits) are **not** documented anywhere in the guide |

Tear down when done (`make demo-reset` between checks if any walkthrough mutates state):

```sh
make demo-down
```

**Demo Mode exceptions (expected; do not treat as doc bugs):**
- **Bible passages** are unseeded (require `cmd/seed-bible` reference data).
- **Discover → YouTube Trending** shows *"Trending is unavailable right now."* (no fixture client).
- **Clerk UI** is replaced by the demo persona picker (excluded by audience rule anyway).

**Done when:** rendered labels, reachability, visual order, mobile gaps, and admin exclusion are confirmed — or Tier 2 is noted as skipped with reason (for example no Docker daemon).

### Tier 3 — Local live spot-check (Optional; local session only)

Run only when a cut changes Bible passages, live Discover Trending, or major new UI that Demo Mode does not cover. Never require live production sign-in in this workflow; cloud sessions skip Tier 3 completely.

Follow the [pr-verification](../pr-verification/SKILL.md) skill:
1. Acquire the verification slot (`node .claude/agent-registry/agent-registry.mjs verify-acquire`).
2. Serve this checkout (`node .claude/scripts/verification-servers.mjs --backend-port <backendPort> --frontend-port <frontendPort>`).
3. Perform **read-only** spot-checks in your own tab on shared `sv-chrome` (`:9222`). Never run create/update/delete actions without explicit owner OK.
4. Always release the slot (`node .claude/agent-registry/agent-registry.mjs verify-release`).

**Done when:** spot-check observations are recorded, or Tier 3 is explicitly marked not needed / skipped.

## 5. Finalize metadata and open PR

1. Update the area index in `ai-tooling/appguide/guide/README.md` with `<target-docs-tag>` and date (and sync any Scope Matrix changes).
2. Measure `read_guide` output size before and after per area (bytes and approximate tokens = `bytes / 4`).
3. Run applicable [self-verification](../../../.agents/rules/self-verification.md) checks in `ai-tooling/` (`go build ./...`, `gofmt -l .`, `go vet ./...`, `go test ./...`, plus the tag-cut `source-exists` check).
4. Open the PR with the [open-pr](../open-pr/SKILL.md) skill. Include `<target-docs-tag>`, drift window, Tier 1/2/3 verification summary, before/after size table, and any escalated items in the PR body.

### Post-`#457` follow-ups

Once PR `#457` merges:
- Update [monthly-maintenance](../monthly-maintenance/SKILL.md) Step 5b to diff from the latest `docs-*` tag (`git tag -l 'docs-*' --sort=-v:refname | head -n 1`) and hand off refreshes to `refresh-app-guide`.
- Update `ai-tooling/appguide` (`appguide.go`, `lint.go`, `guide_test.go`) to drop `Sign-in required`, gate `source-exists` to tag-cut runs, and support an area/entry index with compact reference tables.
- Update `ai-tooling/jeeves/jeeves.go` to carry the verified `docs-NNNNNN` tag and enforce the two-tier truthfulness rule (*"doesn't support that"* vs. *"doesn't cover that yet"*).
- Update `ai-tooling/AGENTS.md` and `.agents/rules/self-verification.md` item 6 to match the tag-cut lint cadence.

**Done when:** all checks pass, metadata matches `<target-docs-tag>`, and the PR is open.
