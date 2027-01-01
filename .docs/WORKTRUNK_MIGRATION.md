# Worktrunk migration status

**Temporary file.** It tracks the trial of [Worktrunk](https://worktrunk.dev) (`wt`), which would replace the numbered worktree slots with one worktree per task. Delete it when the trial ends either way: see [Ending the trial](#ending-the-trial).

**Overall status:** `wt` is the default for new tasks, numbered slots are the fallback. **Last updated:** 2027-01-01.

## Judging the trial

Judge it after 5 PRs or two weeks from the merge of the default switch, whichever comes first. Drop it if any of these keeps happening:

- shells left in a deleted folder
- dependency installs too slow
- two sessions colliding in one worktree

To go back to slots as the default, revert the switch commit and `wt done` each open `wt` branch.

## Worktrunk migration status table

Status values: `Done`, `Ready` (built, unproven in real use), `To do`, `Blocked`, `Keep` (no change planned).

| Item | Today | With Worktrunk | Status | Done when |
|---|---|---|---|---|
| Project config | none | `.config/wt.toml` | Done | Merged to `main` and approved on the Mac |
| Mac setup | none | `wt`, user config, approvals | Done | [Setup](#setup-once-per-mac) finished |
| Start a task | Pick a free slot, `checkout --no-track -b` | `wt new <type/name>` | Ready | 3 real PRs started this way |
| Clean up before review ends | `release-slot.sh <n>` | `wt done <branch>` | Ready | 3 real PRs leave no local worktree or branch |
| Return for review fixes | Re-attach the branch in a free slot | `wt switch <branch>` | Ready | 1 review fix round done |
| Unpushed-work protection | Check inside `release-slot.sh` | `pre-remove` check plus `worktrunk-guard.sh` | Done | Refusal seen once on the Mac |
| Env and local files | `new-worktree.sh` copies `.worktreeinclude` | `wt step copy-ignored`, same list | Ready | App runs in a `wt` worktree |
| Frontend dependencies | Kept in each slot | `pnpm install --dir frontend` per worktree | To do | Install time measured; decide on copying `node_modules` |
| Herdr | Not wired up | A Herdr plugin, or none | To do | Workspace opens and closes with the worktree, or dropped |
| Agent registry claims | Blocks writes to a claimed checkout | Same; it does not recognise `wt done` as a write | To do | Decide whether `wt done` must respect claims |
| Verification slot | One at a time (Chrome, `:5173`) | Same | Keep | n/a |
| `worktree-guard.sh` | Denies `git worktree add` elsewhere | Same | Keep | n/a |
| `enter-worktree-guard.sh` | Allows only a `path` under `.claude/worktrees/` | Same rule, message points to `wt new` | Done | Message reworded |
| `finish-checklist.sh`, `worktree-report.sh` | Written for slots | Handle both `wt` worktrees and slots | Done | Updated, tests pass |
| `AGENTS.md`, `.agents/rules/hard-rules.md`, `WORKTREES.md`, `HOOKS.md`, `SESSION_ENVIRONMENT.md` | Slot rules | Worktrunk rules, slots as fallback | Done | `wt` is the documented default |
| Run the flow from omp | `omp -p` is blocked at approval | `wt new`, `cd`, `wt done` | Blocked | One throwaway task done from omp |
| Subagents | Work in a slot | A `wt` worktree | To do | A subagent commits in one while the main checkout is claimed (create and stage tried, commit not) |
| Slots `1`–`5`, `wt/<n>` branches, `new-worktree.sh`, `release-slot.sh` | In use | Removed | Blocked | Every other row is `Done` or `Keep` |

## Trial results, 2027-01-01

Run from a Claude Code subagent while another session had claimed the main checkout:

- `wt -C <main checkout> new <branch>` worked, including the copy hook.
- A `cd` into the new worktree did not persist in the subagent. Writing by absolute path and `git -C <worktree>` worked.
- `wt done` on a never-pushed branch was refused by the `pre-remove` check, as designed. The empty worktree was removed with `git worktree remove` and `git branch -d`.
- The same check will refuse `wt done` once a merge has deleted origin's branch. Use those two commands then (`-D` after a squash merge).

From `omp -p` (read-only task, default approvals):

- The worktree rule loaded.
- `wt --version` and `cd` needed approval, which print mode cannot give. Bare `pwd` ran.
- omp has no `EnterWorktree` or `ExitWorktree`, so `cd` is its only way in, and whether it persists is untested.
- An interactive omp session was not tried.

## Setup (once per Mac)

Worktrunk needs Git 2.43 or newer (`git --version`; watch for stale Homebrew or `/usr/local/bin/git` installs shadowing Apple Git). This config was verified with `wt` 0.85.1 on macOS.

1. `brew install worktrunk`
2. Add to `~/.config/worktrunk/config.toml` (this path cannot be set in the repo):

   ```toml
   [projects."github.com/CodeWarrior-debug/perspectize"]
   worktree-path = "{{ repo_path }}/.claude/worktrees/{{ branch | sanitize }}"
   ```

3. From the main checkout, with `.config/wt.toml` on `main`: `wt config approvals add`, and read the commands before accepting. Agents cannot answer the prompt, so `wt` fails for them until this is done and again after any change to those commands.

## Rules during the trial

- **Run `wt new` and `wt done` from the main checkout.** Worktrunk reads `.config/wt.toml` from the current worktree, so a branch without that file has neither command. An agent in the worktree leaves it first (`ExitWorktree`, keeping it); otherwise its shell is left in a deleted folder.
- **Start:** `wt new <type/name>`, then `cd` into the printed path (Claude Code: `EnterWorktree` with that `path`), then `pnpm install --dir frontend` if the task needs it.
- **Run `wt done <branch>` when the PR is stable for review:** pushed, CI green, and labelled `ready for review` or needing no demo. Stop the servers you started and release the verification slot first.
- **Not yet for a stacked base:** keep a branch while later branches build on it.
- **Before `wt done`, check that no other live session is using that worktree:** `node .claude/agent-registry/agent-registry.mjs status`.
- **Review fixes:** `wt switch <branch>` brings the worktree back from origin.
- **Never** use plain `wt switch --create` (it starts from local `main`, which lags) or `wt merge` (merges happen on GitHub).
- **Do not install Worktrunk's Claude Code plugin yet:** worktrees it creates also start from the default branch.

## Ending the trial

**Adopted:** finish every row, move the rules above into [WORKTREES.md](WORKTREES.md), then delete this file and its links (`grep -rn WORKTRUNK_MIGRATION .`).

**Dropped:** run `wt done` on each open trial branch, revert the default switch, then revert the commit that added this file. On the Mac, delete the `[projects."github.com/CodeWarrior-debug/perspectize"]` block and run `brew uninstall worktrunk`. The slots were never changed, so nothing else needs restoring.
