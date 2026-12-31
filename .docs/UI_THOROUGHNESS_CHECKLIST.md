# UI Thoroughness Checklist

A cake with a missing layer looks fine from the top. Every UI-facing change here passes through the same stack of layers and surfaces. This checklist makes each PR cover every layer, or say in writing why it doesn't.

It was built from the gaps in [UI_GAP_AUDIT.md](UI_GAP_AUDIT.md). The `(#N)` tags point to the real gap each item would have caught.

**How to use it**
- **Author:** before opening the PR, copy the short PR block (§4) into the description and tick each item, or mark it `n/a — reason`.
- **Reviewer:** check the ticks against the diff. An unticked item with no `n/a` reason blocks the review.
- **Planning** (superpowers plans/specs): list the affected layers in the spec, so the plan's tasks cover them from the start (§5).

---

## 1. The layer stack

A column, field, filter, sort, setting or content type touches some of these layers. Find the ones your change touches, then check every **surface** in §2 that shows that data.

### A. Backend contract
- [ ] **Schema:** a field on the type, plus `ContentSortBy` / `ContentFilter` / `ContentSearchField` entries if it should be sortable, filterable or searchable. (#7: a sort value was missing)
- [ ] **Clearable:** an optional field in an `Update*Input` can be *cleared*, not just left out. Use gqlgen `omittable` or a `clearX` flag, and have the service handle it. (#2)
- [ ] Domain, GORM model, mapper, sort/filter rules in `helpers.go`, resolver/dataloader.
- [ ] Migration **written only**. The PR says it needs a manual `migrate up` in each environment.
- [ ] Pagination: every list field a new consumer relies on has an explicit `first`, and the consumer knows the default (10) and the max (100). (#4)

### B. Frontend data layer
- [ ] The field is selected in **every** query document whose screens should show it: the reading column's `data` fragment (or the table's base, for a pinned/card field), `GET_CONTENT`, `PERSPECTIVE_FIELDS`, creation mutations, and so on. (#8)
- [ ] **A new table column declares its `data` fragment** (`columnFragment`, the GraphQL fields it reads beyond the base), and the coverage proxy in `frontend/tests/unit/fieldSelection/` passes. See [QUERY_BUDGET.md → Field selection](QUERY_BUDGET.md#field-selection).
- [ ] The TS response type is updated to match.
- [ ] **Query keys:** a new list query gets its own key branch. Optimistic `setQueriesData` targets only lists **with the same row shape and the same privacy scope**; others are invalidated, not patched. (#3)
- [ ] Optimistic updates treat "cleared" as `null`, not `?? previous`. (#2)

### C. Grid (ContentLibrary)
A column is one `LibraryColumn` entry in `frontend/src/lib/utils/libraryColumns/`; the [add-grid-column skill](../.claude/skills/add-grid-column/SKILL.md) has the steps. Check what the entry and its neighbours still have to say:
- [ ] **Entry:** in a `columns*.ts` file, listed in both `LIBRARY_COLUMNS` (picker order) and `GRID_ORDER` (grid order).
- [ ] **Renderer or formatter,** **using theme tokens only** (see F).
- [ ] **Tooltip/copy spec** in `libraryColumns/tooltips.ts`, the default, or `false`.
- [ ] **Default visibility:** `views` sets the tier per view; leave it out for picker-only. (#1)
- [ ] **Column picker:** `picker: 'data'`, or `'admin'` if admin-only. (#1)
- [ ] **Sort:** `sort.client` for Loaded mode and mobile; `sort.server` for All mode, or `clientOnly`. (#7)
- [ ] **Filter:** `filter` has `client` matching plus `server` or `clientOnly`; a new set value has its chip label in `setFilterValueLabel`. (#10, #17)
- [ ] **Search scope,** if searchable: `SearchScopeKey`, `SCOPE_TO_GQL_FIELD`, `+page.svelte` `SCOPE_LABELS`.
- [ ] **One label** everywhere: `label` covers header, pickers and chips; the modal and card list are hand-written and show the same string. (#13)
- [ ] The column works in **both** data modes (Loaded = client-side, All = server-side) for sort, filter and search.

### D. Other surfaces (§2 lists them all)
- [ ] Every surface that shows this entity either shows the new data, or the PR says why it doesn't.

### E. State and navigation
- [ ] New view state (tabs, views, modes) is saved in the URL like the existing grid state, or the PR explains why it's session-only. (#9)
- [ ] A new route has a way in (nav link or a clear entry point) and a **useful empty state**, not a dead end. (#14)
- [ ] A new user preference or mutation has a UI that sets it *and* can undo it. (#15)
- [ ] Interactions on the same element don't overlap: hover popover versus click action, focus traps, z-index. (#16)

### F. Visual system
- [ ] **No hex/rgb values in components, renderers or third-party theme params.** Use `var(--color-*)` or `color-mix()` with tokens. (#6)
- [ ] Checked with **every theme preset**, including at least one dark one (Midnight or Terminal). (#6)
- [ ] Empty, loading and error states exist for every surface and **both** data modes.
- [ ] Missing values look the same everywhere: pick "—" or "hide the segment" and use it consistently. (#10)

### G. Tests and docs
- [ ] **Parity test:** a new list entry is covered by a test that compares it with its source of truth (see §3). Tests that only check a list's own shape don't count. (#1)
- [ ] Unit tests for the new column, `gridUrlState` and `FilterChips` behaviour.
- [ ] A component or browser test for any mobile/card-mode behaviour. (#5)
- [ ] The [add-grid-column](../.claude/skills/add-grid-column/SKILL.md) / [add-content-type](../.claude/skills/add-content-type/SKILL.md) skills updated if the change adds a new list or step. (#21)
- [ ] Dead code left over from the change is removed: old components, unused imports, superseded lists. (#18, #20)

---

## 2. Surface matrix

For each entity your PR touches, fill in the row. Each cell is ✅ (shown), ➖ (not shown on purpose, with a reason in the PR) or ❌ (gap, which blocks the PR).

| Entity | Grid (desktop) | Card list (<860px) | Details modal | By-User feed | Compare | Perspective editor | Filter chips | Sort picker | Column picker |
|---|---|---|---|---|---|---|---|---|---|
| Content field | | | | | ➖ | ➖ | | | |
| Perspective field | ➖ | ➖ | | | | | ➖ | ➖ | ➖ |
| Content type | | | | | | ➖ | | ➖ | ➖ |

And for every surface:

| Surface | Desktop | Mobile | Loaded mode | All mode | Light theme | Dark theme | Empty | Error |
|---|---|---|---|---|---|---|---|---|
| (each changed surface) | | | | | | | | |

The mobile column matters most: #5 and #10 were both desktop-only changes that nobody checked at <860px.

---

## 3. Structural fixes so the checklist gets shorter

Every hand-kept list is a layer that can go missing. These changes remove whole groups of checklist items:

1. **One column definition per column:** `LIBRARY_COLUMNS` (`frontend/src/lib/utils/libraryColumns/index.ts`) derives the picker lists, sort picker, `COL_TO_SORT`, `COL_TO_FILTER_KEY`, `COLUMN_LABELS`, export lists, default visibility and ColDefs from one `LibraryColumn` each. Never hand-edit a derived list.
2. **Parity tests** as a backstop for what derivation cannot guarantee, or lists it does not cover:
   - column definitions ⇄ ColDefs, pickers and grid order (`library-columns.test.ts`),
   - column `data` fragments ⇄ the fields each column reads (`fieldSelection/libraryFragments.test.ts`),
   - `ContentSortBy` enum ⇄ `COL_TO_SORT` values (no test yet; read `backend/schema.graphql` as text),
   - `STANDARD_DIMENSIONS` ⇄ `AddFieldSearch` ⇄ `DEFAULT_FIELDS` (`rating-dimension-parity.test.ts`) (#19).
3. **A pre-commit hook blocking hex colours** in `frontend/src/lib/components/**` and `formatting.ts` — implemented in `.hooks/pre-commit` (activated via `make install-hooks`), not CI: it diffs staged changes to files in scope and blocks the commit if an *added* line matches `#[0-9a-fA-F]{3,8}\b|rgba?\(`. Only new lines are checked, so it doesn't retroactively block the handful of pre-existing raw colours already in the codebase. An intentional exception (e.g. a brand colour like YouTube red) is allowlisted inline with a same-line `hex-ok: <reason>` comment. Self-test: `sh .hooks/test-pre-commit-hex-check.sh`.
4. **Query-key shape rule:** each differently shaped list gets its own key branch, so a prefix filter can never cover two row shapes.

---

## 4. Short block for PR descriptions

Paste this under **Test Plan** in `.github/PULL_REQUEST_TEMPLATE/feature.md` and `bugfix.md` (for UI changes):

```markdown
### UI thoroughness ([checklist](.docs/UI_THOROUGHNESS_CHECKLIST.md))
<!-- Tick, or write "n/a — reason". Unticked without a reason = not ready for review. -->
- [ ] **Contract:** schema/sort/filter/search enums; optional fields can be cleared; pagination `first` explicit
- [ ] **Data:** field selected in every query that feeds a surface showing it; query keys/optimistic patches scoped to one shape
- [ ] **Grid:** column entry (both orders), renderer, tooltip spec, `views` tiers, picker, sort, filter, search scope, one label
- [ ] **Surfaces:** grid · mobile cards · details modal · By-User feed · Compare · editor — each ✅ or ➖ with reason
- [ ] **Modes:** Loaded + All · desktop + <860px · light + dark preset · empty/loading/error
- [ ] **State/nav:** URL-saved view state; new route has an entry point + useful empty state; new prefs are reversible
- [ ] **Tokens:** no hex/rgb in components, renderers or AG Grid params
- [ ] **Tests/docs:** parity test for any new list entry; add-grid-column / add-content-type skills updated; dead code removed
```

---

## 5. Where else to use it

| Step | How |
|---|---|
| **Spec / plan** (`superpowers:writing-plans`) | Add a required "Layers & surfaces" section listing §1 A–G and the §2 matrix rows the feature touches. Each ❌ becomes a plan task. |
| **PR template** | Add the §4 block to `feature.md` and `bugfix.md`. |
| **Claude review** (`/code-review`, `code-reviewer` agent, Claude Code Review) | Add a `REVIEW.md` rule (or a `frontend/CLAUDE.md` section) saying "For UI changes, verify each §1 layer against the diff; any list entry added in one registry but not its siblings is a blocking finding." |
| **Self-verification** (`.docs/VERIFICATION.md`) | Add to the local browser pass: resize to 375px, switch to Midnight, and toggle Loaded/All on every changed surface. |
| **CI** | Parity tests (§3.2). |
| **Pre-commit hook** | The hex-colour check (§3.3) — `.hooks/pre-commit`, activated per checkout via `make install-hooks`. |
| **Monthly maintenance** | Re-run this audit, feeding the new PRs since the last audit to the lead reviewer, and add the results to `UI_GAP_AUDIT.md`. |
