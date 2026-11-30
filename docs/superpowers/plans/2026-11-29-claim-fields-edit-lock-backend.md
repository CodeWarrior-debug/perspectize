# Claim Fields and Edit Lock (Backend) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Claims gain context and related items, stop defaulting dates, and cannot be edited or plainly deleted while another user depends on them.

**Architecture:** New keys in the claim's `custom_fields` (no migration). All claim writes move to `gorm_claim_repository.go`, where one dependency query serves the edit lock, delete and the `isLocked` flag. GraphQL gains two inputs and three `Content` fields.

**Tech Stack:** Go, gqlgen, GORM + pgx, Postgres.

**Spec:** `docs/superpowers/specs/2026-11-29-claim-fields-and-edit-lock-design.md` on branch `origin/chore/INI-912-claim-fields-edit-lock-spec` (read with `git show origin/chore/INI-912-claim-fields-edit-lock-spec:docs/superpowers/specs/2026-11-29-claim-fields-and-edit-lock-design.md`).

**Scope:** spec Delivery step 1 only. The frontend (step 2) gets its own plan; cleanup (step 3) waits for the deploy.

## Global Constraints

- No migration, no new index. Never run `migrate` against anything but the local throwaway database below. Never read `.env*` files.
- Context: HTML cleaned with `sanitizeReview`, at most 20,000 characters (runes, of the cleaned HTML). Key `contextHtml`.
- Related items: at most 50 content IDs, no duplicates, not the claim itself, content of any type. Key `relatedContentIds` (JSON numbers).
- Claim text rules unchanged; `response.html` is still written on every create and update.
- Raw `relatedContentIds` never appears in GraphQL `Content.customFields`; items the viewer cannot see are omitted from `relatedContent`.
- A dependency is anything below owned by a user other than the claim's owner: (1) a perspective on it, public or private; (2) a plan item (`user_todos`); (3) content filed under it, by `content.parent_content_id` **or** by a claim's `response.parentContentId`; (4) a claim listing it in `relatedContentIds`. Import job rows do not count.
- Locked means no change to text, context, related items or privacy. Setting the primary category stays allowed. `keepAnonymous` delete stays allowed.
- Copy: update refused → message `Others have built on this claim, so it can't be edited for now.`, code `CLAIM_LOCKED`. Delete refused → message `Others have built on this claim, so it can't be deleted. Keep it as anonymous instead.`, code `CLAIM_HAS_OTHERS` (code unchanged).
- Dates: a sent date is saved; a missing one is never filled in; stored dates survive an update that omits them.
- Repo rules (`backend/CLAUDE.md`): files in `.size-ceilings.txt` may only shrink; `.arch-baseline.txt` may only shrink (`scripts/arch-check.sh --update` after fixing one); every new repository method has a `querycount` assertion; batch lookups use `= ANY(CAST(? AS bigint[]))` with `intsToArray`. One shell command per Bash call. Run `gofmt -l .` before each commit. Conventional Commits.
- Comments say what and why; no ticket numbers or history.

**Tests and databases:** `DATABASE_URL` in the shell may point at the shared database. **Every `go test` command, including each bare one written below, must be prefixed** with this local URL, and nothing else:

```
DATABASE_URL="postgres://demo:demo@localhost:5441/testdb?sslmode=disable" go test -p 1 ...
```

That database is already running and migrated. Do not run `migrate`, do not start or stop Docker, and do not print environment variables. DB tests must PASS, not SKIP (confirm with `-v`). If the database is unreachable, report BLOCKED.

## Review Focus

- An editor's empty output (`<p></p>`, whitespace, `<p><br></p>`) as context must clear it, not store empty markup or show a blank block.
- The owner edits a claim whose stored related item has since become private to someone else: a non-empty new list must not silently drop that hidden link.
- The old form sends `evaluateBy: null` when the owner clears it: that must still clear; omitting it must keep it.
- A dependency created at the same moment as an edit must not slip past the check.
- A non-owner must not learn from `isLocked` that someone has a private perspective on a claim.

---

### Task 1: Repository writes, dependency check and edit lock

**Files:**
- Create: `backend/internal/adapters/repositories/postgres/gorm_claim_repository.go`, `gorm_claim_repository_integration_test.go` (same folder), `backend/internal/core/domain/claim.go`
- Modify: `gorm_content_repository.go` (remove `UpdateClaim`, `DeleteOwnedClaim`, `AnonymizeOwnedClaim`; they move), `core/ports/repositories/content_repository.go`, `core/domain/errors.go`, `core/services/content_service.go` (call the new signatures, behaviour otherwise unchanged), repository mocks under `backend/test/`

**Interfaces — Produces:**

```go
// domain/claim.go
const ClaimContextKey = "contextHtml"
const ClaimRelatedKey = "relatedContentIds"
const MaxClaimContextChars = 20000
const MaxClaimRelatedItems = 50

type ClaimChange struct {
	Text, HTML string
	Set        map[string]any // custom_fields keys to write
	Remove     []string       // custom_fields keys to delete
	Related    *[]int         // nil keeps stored links; empty clears all
	Privacy    *Privacy       // nil keeps stored privacy
}

// ports.ContentRepository
CreateClaim(ctx context.Context, claim *domain.Content, relatedIDs []int) (*domain.Content, error)
UpdateClaim(ctx context.Context, id, ownerID int, build func(current *domain.Content) (domain.ClaimChange, error)) (*domain.Content, error)
LockedClaimIDs(ctx context.Context, ids []int) (map[int]bool, error)
DeleteOwnedClaim(ctx context.Context, id, ownerID int) error   // signature unchanged
AnonymizeOwnedClaim(ctx context.Context, id, ownerID int) error // unchanged
```

`ErrClaimHasOthers` is reused for the lock; reword its comment and message to `others depend on this claim`. A linked ID that is missing or not readable by the author wraps `domain.ErrInvalidInput` with `related content not found`.

**Behaviour:**
- A non-nil `Related` whose merged total (sent plus kept hidden links) exceeds `MaxClaimRelatedItems` wraps `domain.ErrInvalidInput` and writes nothing; cover it in `TestUpdateClaim_Related`.
- `UpdateClaim`, one transaction: `SELECT ... FOR UPDATE` the row scoped by id, owner and claim type (none → `ErrNotFound`); run the dependency check (any → `ErrClaimHasOthers`); call `build` with the locked row; if `Related` is non-nil, lock and verify the newly added IDs, and when the list is non-empty also keep stored IDs that still exist but the owner cannot read; write name, merged `response`, `custom_fields` (`(COALESCE(..) - Remove) || Set`), privacy, `updated_at`, with `clause.Returning{}`. `build`'s error aborts unchanged.
- Lock-and-verify linked IDs: one `SELECT id ... WHERE id = ANY(..) AND <contentAudience.readableSQL> FOR KEY SHARE`; fewer rows than IDs is the invalid-input error. Needed because a related link and a claim's parent have no foreign key.
- `CreateClaim`: `relatedIDs` are the only IDs stored in `relatedContentIds` (capped at `MaxClaimRelatedItems`). The repository also reads `response.parentContentId` from the claim, and lock-and-verifies related IDs plus parent without storing the parent as related. One transaction; neither present → plain insert.
- Dependency check: one query over a set of claim IDs, used by update, delete and `LockedClaimIDs`:

```sql
SELECT c.id FROM content c
WHERE c.id = ANY(CAST(? AS bigint[])) AND c.content_type = ? AND (
  EXISTS (SELECT 1 FROM perspectives p WHERE p.content_id = c.id AND p.user_id <> c.added_by_user_id)
  OR EXISTS (SELECT 1 FROM user_todos t WHERE t.content_id = c.id AND t.user_id <> c.added_by_user_id)
  OR EXISTS (SELECT 1 FROM content k WHERE k.parent_content_id = c.id AND k.added_by_user_id <> c.added_by_user_id)
  OR EXISTS (SELECT 1 FROM content k WHERE k.content_type = ? AND k.added_by_user_id <> c.added_by_user_id
             AND (k.response @> jsonb_build_object('parentContentId', c.id)
                  OR k.custom_fields -> 'relatedContentIds' @> to_jsonb(c.id)))
)
```

(pgx treats `@>` fine; GORM's `?` placeholders do not collide with it.) `LockedClaimIDs` with no IDs issues no query.
- `DeleteOwnedClaim`: lock the row `FOR UPDATE`, replace the two counts with the shared check, otherwise as today.

- [ ] **Step 1: Write failing integration tests** in `gorm_claim_repository_integration_test.go`:
  - `TestLockedClaimIDs_EachDependencyKind`: table of perspective-public, perspective-private, todo, child by `parent_content_id`, claim by `response.parentContentId`, claim by `relatedContentIds` → locked; the same six created by the owner → not locked; none → not locked. Assert `querycount` 1 for 1 and for 50 IDs, 0 for none.
  - `TestUpdateClaim_RefusedWhenLocked`: returns `ErrClaimHasOthers`, row unchanged, `build` not called; after deleting the dependency it succeeds.
  - `TestUpdateClaim_ConcurrentDependency`: open a transaction that inserts another user's perspective and holds it; start `UpdateClaim` in a goroutine; assert it has not returned after 300ms; commit; assert it returns `ErrClaimHasOthers`. Repeat with the dependency being a `CreateClaim` that links the target.
  - `TestUpdateClaim_MergesCustomFields`: stored `effectiveDate` and an unrelated key survive a change that sets only `contextHtml`; `Remove` deletes a key.
  - `TestUpdateClaim_Related`: newly added private item of another user → invalid input, nothing written; a stored link that became hidden survives a non-empty replacement; an empty list clears all; nil keeps.
  - `TestCreateClaim_LinkedNotReadable`: invalid input, no row inserted.
  - `TestDeleteOwnedClaim_BlockedByLinkOrChild`: kinds 3 and 4 block with `ErrClaimHasOthers`; `AnonymizeOwnedClaim` still works.
  - `querycount` exact assertions for `CreateClaim` (with and without links), `UpdateClaim` and `DeleteOwnedClaim` at today's cost.
- [ ] **Step 2: Run** `go test ./internal/adapters/repositories/postgres/ -run Claim -v` against the local database. Expected: FAIL (compile errors / undefined).
- [ ] **Step 3: Implement** the signatures above; adapt the service minimally (its `UpdateClaim` passes a `build` that reproduces today's date behaviour: effective date from the input, else stored, else today; `evaluateBy` in `Remove` unless sent). Move or update existing sqlmock tests of the three moved methods.
- [ ] **Step 4: Run** the same command (PASS, no SKIP), then `go build ./...`, `go test ./...`, `gofmt -l .`, `scripts/arch-check.sh`. All clean.
- [ ] **Step 5: Commit** `feat: lock claims that others depend on`

---

### Task 2: Service rules for dates, context and related items

**Files:**
- Create: `backend/internal/core/services/content_claim_fields.go` (move `normalizeClaimText`, `claimDates`, `claimCustomFields`, `claimHTML` and add the new helpers here; `content_service.go` must shrink. Move only free functions: the `ContentService` claim methods stay in `content_service.go`, because `.arch-baseline.txt` is keyed by file and a moved method counts as a new violation)
- Modify: `content_service.go`, `core/ports/services/content_service.go`
- Test: `backend/test/services/content_service_claim_test.go` (add cases; update ones that expect a defaulted date)

**Interfaces — Consumes:** Task 1's repository methods and `domain` constants.
**Produces:**

```go
// ports/services inputs (CreateClaimInput / UpdateClaimInput gain)
ContextHTML       *string // nil: omitted (update keeps); "" or no visible text: none/clear
RelatedContentIDs *[]int  // nil: omitted; empty: none/clear
// UpdateClaimInput only
ClearEvaluateBy   bool    // explicit null from the client
// service
func (s *ContentService) LockedClaimIDs(ctx context.Context, ids []int) (map[int]bool, error)
```

**Rules:**
- Create stores only what was sent; no dates and nothing else → `CustomFields` nil (SQL NULL). `time.Now()` leaves the claim path entirely.
- Update: `effectiveDate` non-empty → set, else untouched. `evaluateBy` value → set; `""` or `ClearEvaluateBy` → remove; nil → untouched. Format and order are validated on the resulting pair (sent value, else stored) whenever either date is sent; no date sent → no validation.
- Context: `sanitizeReview`; if the result has no text once tags and `&nbsp;`/whitespace are removed it is empty (a link or text counts; `<p><br></p>` does not). Over `MaxClaimContextChars` → `ErrInvalidInput`.
- Related: each positive; no duplicates; at most `MaxClaimRelatedItems`; on update not the claim's own ID. Each violation → `ErrInvalidInput`.
- `CreateClaim` passes only the related IDs to the repository (the repository locks the parent itself); the existing parent not-found behaviour is unchanged.
- `storedEffectiveDate` is deleted (the `build` callback has the row).

- [ ] **Step 1: Write failing tests:** `create stores no date by default` (`CustomFields == nil`); `create stores a sent date`; `update keeps stored dates when omitted`; `update clears evaluateBy on ClearEvaluateBy and on ""`; `update rejects evaluateBy before stored effectiveDate`; `context is sanitised` (`<p>a<script>x</script></p>` → `<p>a</p>`); `empty editor output clears context` (`""`, `"  "`, `"<p></p>"`, `"<p><br></p>"`, `"<p>&nbsp;</p>"`); `context over 20000 runes rejected`, exactly 20000 accepted; `related: 51 rejected, 50 accepted, duplicate, zero, self rejected`; `only related IDs are passed to the repository, not the parent`; `update with nil related leaves Related nil; empty sets Remove/clears`.
- [ ] **Step 2: Run** `go test ./test/services/ -run Claim -v`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same (PASS), then `go test ./...`, `gofmt -l .`, `scripts/arch-check.sh --update` if the `time.Now` baseline line is now gone, then `scripts/arch-check.sh`.
- [ ] **Step 5: Commit** `feat: add claim context and related items, stop defaulting dates`

---

### Task 3: GraphQL surface

**Files:**
- Modify: `backend/schema.graphql`, `backend/gqlgen.yml`, `resolvers/helpers.go` (net lines must not grow), `resolvers/content.resolvers.go` (move the three claim mutations out), `graphql/dataloader/dataloader.go`
- Create: `resolvers/content_claim.resolvers.go`, `resolvers/content_claim_fields.go`
- Test: `backend/test/resolvers/claim_resolver_test.go`, `graphql/dataloader/dataloader_test.go`, `backend/test/roundtrips/claim_test.go`

**Interfaces — Consumes:** Task 2's service inputs and `LockedClaimIDs`.
**Produces (the frontend plan relies on these names):**

```graphql
# CreateClaimInput and UpdateClaimInput
contextHtml: String
relatedContentIDs: [IntID!]
# Content
"CLAIM only: sanitised context and clarification; null when none."
contextHtml: String
"CLAIM only: related items the viewer can read, in stored order; [] when none, null for other types."
relatedContent: [Content!]
"CLAIM only, and only for its owner: true while others depend on it. Null otherwise."
isLocked: Boolean
```

- `UpdateClaimInput.evaluateBy` becomes `omittable: true` in `gqlgen.yml` (explicit null → `ClearEvaluateBy`). Mark `effectiveDate` and `evaluateBy` on both inputs deprecated in their schema descriptions and fix the "defaults to today" comments.
- `domainToModel` moves `contextHtml` and `relatedContentIds` out of `customFields` (an emptied map → null) into `ContextHtml` and a `RelatedContentIDs []int` extra field.
- The stripping logic lives in `content_claim_fields.go`; `domainToModel` changes by a single call.
- `relatedContent` loads with `ContentByID.LoadAll` (one batch), filtered by `canViewContent`, missing ids skipped.
- New loader `ClaimLockedByID *dataloadgen.Loader[int, bool]`; the resolver returns null without loading unless the viewer is the claim's owner.
- Errors: `ErrClaimHasOthers` from update → `CLAIM_LOCKED`; from delete → `CLAIM_HAS_OTHERS`, both with the Global Constraints copy.
- After `make graphql-gen`, follow `backend/CLAUDE.md` → GraphQL (copy stubs, delete the stray `schema.resolvers.go`).

- [ ] **Step 1: Write failing tests:** `customFields never contains relatedContentIds or contextHtml`; `relatedContent omits another user's private item for a different viewer`; `isLocked is null for a non-owner and for a non-claim`; `updateClaim on a locked claim returns CLAIM_LOCKED`; `deleteClaim returns the new copy with CLAIM_HAS_OTHERS`; `evaluateBy: null sets ClearEvaluateBy, omitted does not`; loader test `N isLocked loads → 1 service call`; roundtrips pin for `createClaim` with 2 related, `updateClaim`, and a list of 3 claims selecting `relatedContent { id name } isLocked` (use `RT_MEASURE=1` to read today's counts, then assert exactly; the list count must not grow with the number of claims).
- [ ] **Step 2: Run** the three packages. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `go build ./...`, `go test -p 1 ./...` with the local `DATABASE_URL` (roundtrips PASS, not SKIP), `go vet -tags perf ./internal/perf/...`, `gofmt -l .`, `scripts/arch-check.sh`. Also `grep -rn "defaults to today" backend frontend/src` and fix stale backend wording.
- [ ] **Step 5: Commit** `feat: expose claim context, related items and lock state`
