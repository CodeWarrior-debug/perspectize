# Coding standards

Repo-wide principles that apply to backend and frontend code alike. Tool commands and per-stack details live in the linked docs.

## Dead code

**A function or export is live only if it has at least one non-test caller.** A test that calls it does not keep it alive. Code that only tests exercise is dead: delete it, or (if it is a deliberate keep) record the keep in the tool's ignore list with a reason.

- Deliberate keeps go in the tool's ignore configuration with a one-line reason, never as a test caller added to make the tool quiet.
- Detection is report-only, not a CI gate. The monthly maintenance routine runs the tools and triages the output in one PR.
- Tooling and commands: [.docs/LOCAL_DEVELOPMENT.md → Dead code](.docs/LOCAL_DEVELOPMENT.md#dead-code).
- Do not rely on `golangci-lint`'s `unused` linter for this rule: its `run.tests` defaults to true, so test usage counts as live.
