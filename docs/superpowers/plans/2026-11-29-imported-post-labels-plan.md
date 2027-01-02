# Imported Post Labels Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Webpages carry free-text labels, set on staged rows and imported pages from a file, shown and filterable on the import sheet and in the Library.

**Architecture:** Labels live in JSONB (`import_job_items.facts.labels`, `content.response.labels`), so no migration. One admin mutation writes both. The frontend reads them from the existing `facts` and `webPage` JSON.

**Tech Stack:** Go (gqlgen, GORM), SvelteKit (Svelte 5, TanStack Query, AG Grid).

**Spec:** `docs/superpowers/specs/2026-11-29-imported-post-labels-design.md`

## Global Constraints

- At most 10 labels per item, each 1–60 characters after trimming; duplicates dropped; order kept; an empty list is never stored.
- 1 to 5,000 entries per request; one invalid entry refuses the whole request.
- Admin only. Constant statement count whatever the entry count.
- No migration; nothing here writes to the shared database. The label file is never committed.
- Size-ceilinged files get no added lines; new code goes in new files.

## Review Focus

- A label with surrounding spaces, or the same label twice: trimmed and stored once.
- `[]` for an item: labels removed from row and page, not stored as an empty list.
- The same `externalId` twice in one request: refused.
- A row with no matching page, and a page added by hand at a staged URL: the first is counted only as a row; the second is updated.
- A label filter containing `%` or `_`: matched literally.

---

### Task 1: Domain, staging and import carry labels

**Files:** `internal/core/domain/labels.go` (new), `domain/import_job.go` (`ImportFacts.Labels []string json:"labels,omitempty"`), `domain/content.go` (`WebPageMeta.Labels []string json:"labels,omitempty"`), `services/import_service_file.go` (validate), `services/import_service_webpage.go` (`prefetchedPage` copies). Test: `domain/labels_test.go`, `test/services`.

**Produces:** `domain.NormaliseLabels(in []string) ([]string, error)` — nil for an empty result; error wraps `ErrInvalidInput`.

- [ ] Failing tests: trim and dedupe; empty list gives nil; 11 labels, a blank label and a 61-character label error; staging keeps `facts.labels`; an imported row's page metadata has them.
- [ ] Implement; `go test ./internal/core/... ./test/services/`; commit `feat(import): carry labels on staged pages`.

### Task 2: Set labels on existing data

**Files:** `ports/repositories/import_job_repository.go`, `postgres/gorm_import_labels.go` (new), `ports/services/import_service.go`, `services/import_service_labels.go` (new), `schema.graphql`, `resolvers/import.resolvers.go`. Tests: `postgres/import_labels_query_count_test.go`, `test/services/import_service_labels_test.go`; update port mocks.

**Produces:**
- `domain.ItemLabels{ExternalID string; Labels []string}`, `domain.SetLabelsResult{ItemsUpdated, PagesUpdated int; UnknownExternalIDs []string}`
- `ImportJobRepository.SetItemLabels(ctx, sourceID int, items []domain.ItemLabels) (domain.SetLabelsResult, error)` — one statement (CTE over `jsonb_to_recordset`).
- `ImportService.SetImportItemLabels(ctx, actor, sourceID int, items []domain.ItemLabels)`
- GraphQL `setImportItemLabels(input: SetImportItemLabelsInput!): SetImportItemLabelsResult! @auth`, as in the spec.

- [ ] Failing tests: non-admin forbidden; 0 and 5,001 entries refused; duplicate or blank `externalId` refused; labels normalised before the repository; statement count 1 for 1 and 50 entries; integration (skips without a DB): row and hand-added page updated, `[]` removes the key, unknown ID reported, title and import status unchanged.
- [ ] Implement, `make graphql-gen`, remove the stray `schema.resolvers.go`; `go build ./...`; `go test ./...`; commit `feat(import): set labels on staged rows and their pages`.

### Task 3: Filter and expose labels in the Library API

**Files:** `domain/pagination.go` (`WebPageLabel *string`), `schema.graphql` (`ContentFilter.webPageLabel: String`), `postgres/gorm_content_labels.go` (new: `applyWebPageFilters(query, filter)`), `resolvers/helpers_webpage.go` (new: moved `webPageGridPayload` with `labels`, and `applyWebPageFilterInput`); swap one line each in the two ceilinged callers.

- [ ] Failing tests: filter SQL is a case-insensitive match over `response->'labels'` elements with `%`/`_` escaped, webpage rows only; blank filter adds nothing; grid payload `labels` is `[]` when absent.
- [ ] Implement; `scripts/arch-check.sh`; commit `feat(content): filter webpages by label`.

### Task 4: Frontend import page

**Files:** `utils/labelsFile.ts` (new), `queries/imports/labels.ts` and `useSetImportItemLabels.ts` (new), `components/imports/ImportLabelsButton.svelte` (new), `routes/import/[id]/+page.svelte`. Tests: `tests/unit/labelsFile.test.ts`, `tests/components/ImportLabelsButton.test.ts`.

**Produces:** `parseLabelsFile(text: string): { externalId: string; labels: string[] }[]`, throwing `ImportFileError`.

- [ ] Failing tests: bad JSON, not a list, bad entry; button hidden for non-admin and without a `CANDIDATE_FILE` source; success shows the three counts and refreshes the job's items; server refusal shown; sheet column header is "Labels" with a text filter.
- [ ] Implement; commit `feat(import): set labels from a file`.

### Task 5: Library column and details tile

**Files:** `utils/webPage.ts` (`webPageLabelsOf(row): string[]`), `libraryColumns/columnsWebLabels.ts` (new: `webLabelsColumn`, filter key `weblabel`, server `textField('webPageLabel')`), `libraryColumns/index.ts`, `filterCodec.ts`, `tooltips.ts`, `WebPageTiles.svelte`. Tests: column definition and tile states (with and without labels).

- [ ] Failing tests; implement; `pnpm run test:run`; `pnpm run check`; `scripts/arch-check.sh`; commit `feat(library): labels column, filter and details tile`.

### Task 6: Verify and open the PR

- [ ] `go build ./...`, `gofmt -l .`, `go test ./...`, `go vet -tags perf ./internal/perf/...`, frontend suite and check. Push, open the PR (`needs-demo-evidence`), release nothing until review.
