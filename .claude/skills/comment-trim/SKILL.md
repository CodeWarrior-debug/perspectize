---
name: comment-trim
description: Trim existing comments in the files this branch touches, with renames and docs in their own commits. Use when pre-push reports untrimmed comments, or before opening a PR.
---

The worklist is the output of:

    node .hooks/no-new-comments.mjs --strict --touched <base> HEAD

`<base>` is the branch this work stacks on (`git merge-base origin/main HEAD` when it is not stacked). Work only the listed files. Finish and commit the feature work first.

## Decide per comment

Take the first that fits.

1. **Restates the code, or is stale** → delete.
2. **Explains what a name should say** → rename or extract, then delete.
3. **Warns of a behaviour a test can hold** → write the test, named for the reason, then delete.
4. **States a rule across files** → encode it in `.go-arch-lint.yml`, dependency-cruiser or ESLint; failing that, add it to the nearest AGENTS.md, or an ADR in `docs/adr/` for a decision. Then delete.
5. **Constraint outside this repo** → keep, with its URL.
6. **Anything else a reader would get wrong without** → keep it short, with `why-ok: <reason>`.

Read the code before deciding; a comment can be wrong. When a comment and the code disagree, report it and leave both for the owner.

## Rename limits

Rename only identifiers internal to the repo. GraphQL schema names, database columns, environment variables, routes, storage keys and telemetry names are contracts: ask first.

## Commits

One concern each, in this order, never mixed with feature work:

1. `chore(comments): trim <area>` — deletions and `why-ok` rewording only. Pre-push rejects it if any code changed.
2. `test: ...` — one per behaviour, then the deletion it allows in a following `chore(comments)` commit.
3. `refactor(names): <old> to <new>` — one per rename, all callers included.
4. `docs: ...` — AGENTS.md or ADR additions.

Run the tests for each renamed package before committing it. Then rerun the worklist until it is empty, and list in the PR body what was renamed, what moved to docs and what was kept with `why-ok`.
