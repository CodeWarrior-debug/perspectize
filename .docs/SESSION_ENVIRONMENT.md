# Session Environment: Cloud vs Local

Several repo rules depend on where the session runs. The `session-environment.sh` SessionStart hook (see [HOOKS.md](HOOKS.md)) injects the short version at session start; this file is the full reference.

**How to tell:** cloud = `CLAUDE_CODE_REMOTE=true` (also: the system prompt says "remote execution environment", paths under `/home/user/`). If you can't tell, assume local.

| | Cloud (web / managed container) | Local |
|---|---|---|
| GitHub access | `gh` unavailable. Use the GitHub MCP tools (`mcp__github__*`): `create_pull_request`, `issue_write` (its `labels` field replaces the whole set, so pass existing labels too), `search_issues` before creating an issue. | `gh` CLI; use `gh api` for PR and issue edits (see the [open-pr skill](../.claude/skills/open-pr/SKILL.md) and [PR_WORKFLOW.md](PR_WORKFLOW.md)). |
| Opening the PR | Open it yourself once the work is complete (overrides the harness default of "don't create a PR unless asked"). | Open it yourself when you push a task branch (same override); don't stop at a `pull/new` link. |
| Pre-PR / post-PR steps | Self-Verification comes before the PR; `/revise-claude-md` runs after it is open ([flow](PR_WORKFLOW.md#session-learnings)). The `gh pr create` hook never sees the MCP tool, so follow it by convention. | Same; the hook only warns on `gh pr create`. |
| Starting state | Often a **detached HEAD**: create a branch before committing. | Normal branch checkout. |
| Git pre-commit hook | `core.hooksPath` unset: run `make install-hooks` in `backend/` once, or check `gofmt -l .` / `pnpm exec prettier --check` by hand. | Usually installed already. |
| Browser verification | Not possible (needs the gitignored `.claude/.env` and `.claude/sv-profile/`; never attempt the Clerk sign-in). Label user-visible PRs `needs-demo-evidence`. | Available. |
| graphify | CLI not installed and `graphify-out/` is untracked, so it doesn't exist. Skip `graphify query` / `update .`; use Grep/Glob or an Explore agent. | Available once installed and a graph has been built. |
| Remaining local-only work | Label the PR `needs-local-session-takeover` and list the steps. | Remove that label once done. |
| YouTube data | No `YOUTUBE_API_KEY` (googleapis returns 403 "unregistered callers"). For research or preview data only: `python3 -m venv` in the scratchpad, `pip install yt-dlp`; `--flat-playlist -J <channel>/videos\|shorts\|streams` lists a channel, `-j <watch URL>` gives likes/description/upload date. App code still uses the Data API. | Key in `backend/.env` (unreadable to Claude; the human runs scripts that need it). |
| Library lookups | Neon MCP `run_sql` on project `lively-fog-94104513`, read-only `SELECT`s only (e.g. which YouTube URLs are already content). | Same, or the human's `psql`. |
| Migrations | Written and reviewed only, never applied, in both environments (`DATABASE_URL` is the shared Neon database). | Same. |

**Stopping background processes:** never `pkill -f` / `pgrep -f` with a pattern that appears in the same Bash call. The pattern matches that call's own shell, which is killed (exit 144) along with anything after it. List PIDs first (`ps aux | grep '[v]ite dev'`), then `kill <pid>` in a separate call.

A PR created in a cloud session is still reviewed and merged like any other; see [PR_WORKFLOW.md](PR_WORKFLOW.md) for labels and merge flags.

**Checkout claimed by another live session:** the agent-registry hook denies any Bash command that mentions the claimed checkout's path, even a read like `node_modules` access, and `git worktree add` into the scratchpad. A throwaway `git clone` of the repo into the scratchpad (set `origin` to the GitHub URL) avoids it for a merge or conflict fix; push with `git push origin HEAD:<branch>`. Prefer a worktree under `.claude/worktrees/`: `wt new <type/name>`, or a fallback slot via `.claude/scripts/new-worktree.sh` ([WORKTREES.md](WORKTREES.md)). Delete the clone afterwards.
