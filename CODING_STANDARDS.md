# Coding standards

Repo-wide principles that apply to backend and frontend code alike. Tool commands and per-stack details live in the linked docs.

## Dead code

**A function or export is live only if it has at least one non-test caller.** A test that calls it does not keep it alive. Code that only tests exercise is dead: delete it, or (if it is a deliberate keep) record the keep in the tool's ignore list with a reason (below).

- CI enforces it: a new finding fails the build (`backend/scripts/deadcode-check.sh` in `ci.yml`, `frontend/scripts/deadcode-check.sh` in `frontend-test.yml`). Each stack's `.deadcode-baseline.txt` is empty and may not grow.
- What counts as a caller: Go checks functions reachable from the `main` packages. The frontend also counts a use inside the defining file (the symbol is live; only its `export` is for tests).
- A deliberate keep is the owner's decision. It goes in `backend/.deadcode-allow.txt` (test seams and test helpers only) or `frontend/knip.jsonc`, with a reason, never as a caller added to make the tool quiet.
- Tooling and commands: [.docs/LOCAL_DEVELOPMENT.md → Dead code](.docs/LOCAL_DEVELOPMENT.md#dead-code).
- Do not rely on `golangci-lint`'s `unused` linter for this rule: its `run.tests` defaults to true, so test usage counts as live.
