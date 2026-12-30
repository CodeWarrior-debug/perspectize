---
name: add-content-type
description: Use when speccing or implementing a new Perspectize content type (e.g. Podcast, Article) end to end, covering spec decisions, per-type surfaces, backend, frontend, tests and rollout.
---

# Add a content type

A content type is a `contentType` value on the one `Content` table, with type-specific metadata in the `response` JSONB column. The work is mostly the many surfaces that must each learn about the type, so it runs in four phases. Finish each phase's **Done when** before starting the next.

| File | Read it for |
|------|-------------|
| [DECISIONS.md](DECISIONS.md) | Per-type surface checklist, Decisions 1-9, summary matrix |
| [IMPLEMENTATION.md](IMPLEMENTATION.md) | Key files, Steps A-L, tests, verification, enum casing |
| [MOVIE_EXAMPLE.md](MOVIE_EXAMPLE.md) | The Movie worked example and what went wrong on it |

## Rules for the whole job

- **PR label:** label the spec PR and every PR of the first implementation `new-content-type` ([PR_WORKFLOW.md](../../../.docs/PR_WORKFLOW.md#new-content-type-label)), including each PR of a multi-PR implementation.
- **Migrations are written and reviewed only, never applied.** `DATABASE_URL` is the shared database: never run `make migrate-*` ([backend/CLAUDE.md](../../../backend/CLAUDE.md) covers numbering).
- Add Content is the single entry point. A type never gets its own header button or popover.

## Phase 1: Spec

The [content-type designer](../../../tools/content-type-designer/README.md) helps plan columns, tooltips and the details view, and lists the surfaces still undecided. A visual preview page of the proposed type is the `content-type-preview` skill's job. Nothing in this phase changes product code.

1. Check the source's terms first ([Decision 9](DECISIONS.md#decision-9-source-terms-and-liability)): what may be **stored**, not only fetched. This can rule out whole fields.
2. Read the [Movie retrospective](MOVIE_EXAMPLE.md#movie-retrospective) to see how surfaces get missed.
3. Answer [Decisions 1-8](DECISIONS.md#decision-1-how-is-content-ingested) in the spec, including an explicit Discover answer ([Decision 7](DECISIONS.md#decision-7-discover-page)) and the five import-preview questions ([Decision 8](DECISIONS.md#decision-8-import-preview--enough-for-an-informed-decision)).
4. Answer every row of the [per-type surface checklist](DECISIONS.md#per-type-surface-checklist) in the spec.

**Done when:** every checklist row and every decision has an answer or "n/a because ...". An unanswered row is a blocker: stop and get the answer before writing code.

## Phase 2: Backend

Follow [Steps A-G](IMPLEMENTATION.md#backend): domain, adapter, schema, service, sort rules, filters, resolver, wiring. Three places fail quietly or late:

- Create goes through `createContent` (one new field on `CreateContentInput`) and the shared service pipeline ([Step D](IMPLEMENTATION.md#step-d-service-method)).
- A computed sort key needs a scanned read-only model field, or page 2 repeats page 1 ([Step E](IMPLEMENTATION.md#step-e-sort-rules)).
- Every column the spec marks filterable needs its server condition now ([Step E2](IMPLEMENTATION.md#step-e2-filters-every-filterable-column)).

Write [backend tests](IMPLEMENTATION.md#backend-1) alongside. Anything touching DB access also carries a query-count test ([QUERY_BUDGET.md](../../../.docs/QUERY_BUDGET.md)). First run `test -n "$DATABASE_URL"`. Exit 0 means it is set, and integration tests write to whatever it names: don't run `go test ./...` unless that is a throwaway database. Otherwise leave them to CI.

**Done when:** `go build ./...` passes, `gofmt -l .` is empty, the new backend tests pass, and each sortable and filterable field in the spec has a test.

## Phase 3: Frontend

Follow [Steps H-L](IMPLEMENTATION.md#frontend): registry, types and queries, detection, Add Content form, item cell, details modal, mobile cards, columns and filters. For each new column, use the [add-grid-column](../add-grid-column/SKILL.md) skill. Write [frontend tests](IMPLEMENTATION.md#frontend-1) per state.

**Done when:** `pnpm run check` and `pnpm run test:run` pass in `frontend/`, and every frontend row of the checklist has a pinning test.

## Phase 4: Verification and rollout

1. Run the [verification list](IMPLEMENTATION.md#verification), including filter parity in both data modes.
2. Re-walk the [checklist](DECISIONS.md#per-type-surface-checklist) row by row against the built type.
3. Record rollout in the PR body: API token per environment, deploy order (backend before frontend if the frontend needs the new schema), migration numbers checked against other branches, indexes, and evidence recorded against a throwaway Neon branch.

**Done when:** every row has an answer and a pinning test, the verification list has results (or names what could not be run), and the PR carries `new-content-type` and the rollout checklist.
