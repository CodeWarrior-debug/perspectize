---
name: track-work
description: Gives plans and tasks their IDs and keeps their status true. Use when starting a feature that needs a plan, when saving or finishing a Superpowers plan, before opening a PR that carries a plan ID, or when asked what is planned, in progress or done.
---

# Track work

IDs: phase `26`, plan `26-01`, task `26-01-T3`. GSD counts a plan as done when its
`-SUMMARY.md` stands beside its `-PLAN.md`, so the PR that carries the summary changes the
status when it merges. Nothing else updates it.

Run everything from the project's checkout as `node .claude/skills/track-work/track.mjs <command>`.

## Start

1. Is there a phase for this work in `.planning/ROADMAP.md`? Use it. If not:
   `new "<title>" --goal "<what is true when it is done>"`. This claims the number on origin, so
   parallel worktrees never share one. Never pick a number by hand.
2. `plan <phase>` prints the plan's path. Save the Superpowers plan there instead of in
   `docs/superpowers/plans/`. Specs stay in `docs/superpowers/specs/`.
3. Keep Superpowers' `### Task N: <name>` headings: they become the task IDs.

If `new` cannot reach or write to origin, say so and stop. Do not invent an ID.

## Build

- Put the plan ID in commit subjects: `feat(26-01): read the filter`.
- Execute with Superpowers as usual. `status` shows tasks finished so far, read from its ledger.

## Finish

1. **Before Superpowers deletes its workspace**, run `done <plan> [--pr <number>]`. It copies the
   task results out of the ledger, and refuses while a task is open. Use `--force` only after
   checking the work yourself, and say why in the PR.
2. Commit the summary in the PR that finishes the plan. Earlier PRs of the same plan leave it out.
3. Run `check` before opening the PR.

## Close a phase

When every plan of the phase is done and the feature was checked, write
`<NN>-VERIFICATION.md` in the phase folder:

```markdown
---
phase: 26-saved-filters
status: passed
verified: 2027-01-02T00:00:00Z
---

What was checked, how, and the result.
```

Then, on a machine with GSD, run
`node ~/.agent-home/gsd/gsd-core/bin/gsd-tools.cjs phase complete 26` and commit what it changes.
Write `passed` only for checks that were really done.

## Reports

`status` needs nothing installed. With GSD in Claude Code: `/gsd-progress`, `/gsd-stats`,
`/gsd-health`. They may suggest `/gsd-plan-phase` or `/gsd-execute-phase`; plan and build with
Superpowers instead.
