---
alwaysApply: true
---

# Self-Verification (MANDATORY)

**Before claiming work is complete, pushing, or creating a PR**, run the relevant subset and report the output summary, not just "tests pass":

1. **Build**: `go build ./...` in `backend/` — zero errors
2. **Format**: `gofmt -l .` in `backend/` — empty (CI's `Build` job fails otherwise). `make install-hooks` (once per checkout, in `backend/`; no root target) auto-fixes on every commit.
3. **Backend tests**: `go test ./...` in `backend/` — all pass. **First run `test -n "$DATABASE_URL"`** (exit 0 = set): integration tests write to whatever it names, so never run them against the shared Neon DB; use a throwaway database ([backend/AGENTS.md → Testing](../../backend/AGENTS.md#testing)) or leave them to CI.
4. **Frontend tests**: `pnpm run test:run` in `frontend/` — all pass
5. **Query budget**: a change touching DB access or data fetching carries a query-count test (backend) / cache-contract test (frontend) — [.docs/QUERY_BUDGET.md](../../.docs/QUERY_BUDGET.md)
6. **AI tooling**: `go build ./...`, `gofmt -l .`, `go vet ./...` and `go test ./...` in `ai-tooling/` (the test run includes the app-guide lint, which checks guide `Source` paths against `frontend/`, so frontend renames and moves can fail it)
7. **Stale references**: after renaming/moving files or paths, grep the whole repo for old names

**Mutation testing** (`make mutate` in `backend/`, `pnpm run mutate` in `frontend/`; slow, run deliberately): a run where nothing survives is a harness bug, not a pass — hand-apply one mutant and confirm the suite fails before trusting a score. **Report what it says about the tests:** "your tests caught X of Y planted bugs (killed)", "missed Z (lived/survived)", "N places no test runs (not covered)"; "efficacy" is the tests' efficacy. Give the all-in figure (caught ÷ every planted bug) beside efficacy. Language table, baselines, pitfalls: `docs/superpowers/specs/2026-09-29-test-hardening-spike.md`.

**Demo evidence runs do no create, update or delete without the owner's explicit OK** (demo stack included), and **PR bodies carry no non-public info** (write `REDACTED`).

**Browser verification is local-only.** Cloud / CI / fresh-machine sessions must **not** attempt the Clerk sign-in: run only the checklist above and label a user-visible PR `needs-demo-evidence` ([details](../../.docs/PR_WORKFLOW.md#demo-requirement-ready-for-review)).

Unreadable `.env*` files are expected, not a broken setup. Evidence capture: [.docs/VERIFICATION.md](../../.docs/VERIFICATION.md).

**Restart the verification servers after a backend schema change.** They serve the build from before the change; the symptom is `unknown field` on a new input field or a missing mutation. Fix: `verify-release`, then `verify-acquire`, then rerun the script.
