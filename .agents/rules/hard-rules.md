---
alwaysApply: true
---

# Hard rules

- **No chained bash commands:** run each shell command as its own Bash tool call, never joined with `&&`. Chained commands don't match permission allow-list patterns and block on approval prompts. Applies to all agents and subagents.
- **Never run `make migrate-up` / `make migrate-down` (or `migrate ... up/down`)** during dev or verification — `DATABASE_URL` is the **shared Neon database**. Migrations are written and reviewed only, then applied manually per environment at rollout. Details and numbering: `backend/AGENTS.md` → Migrations.
- **One worktree per task, made with Worktrunk (`wt`, on trial):** from the main checkout run `wt new <type/name>` (branches from fresh `origin/main`), then `cd` into the printed path before any write (Claude Code: `EnterWorktree` with that `path`), and `pnpm install --dir frontend` if needed. When the PR is pushed, CI is green and it is labelled `ready for review` or needs no demo, check `node .claude/agent-registry/agent-registry.mjs status` for another session there, stop your servers, then from the main checkout run `wt done <branch>`; `wt switch <branch>` brings it back for review fixes. Keep a stacked base until nothing builds on it. Never use `wt switch --create` or `wt merge`.
- **Worktrees live only under `.claude/worktrees/`**, never a scratchpad, `/tmp` or sibling folder, and never `EnterWorktree` with a `name` (hooks deny these). Whoever creates one removes it when done (push or discard its work first). **Fallback** when `wt` is missing or fails (for example its config is not approved, or a subagent cannot leave a claimed checkout): a numbered slot `1`–`5` with `new-worktree.sh` and `release-slot.sh`. Details: [.docs/WORKTREES.md](../../.docs/WORKTREES.md), [.docs/WORKTRUNK_MIGRATION.md](../../.docs/WORKTRUNK_MIGRATION.md).
- **Sign in only as the agent test user, and only through the sign-in scripts** (local sessions; `http://localhost:5173` and PR commit previews): never type or read credentials yourself, never production or the dev/staging site. If a script can't do it, ask the human. `.env*` files (except `.env.example`) are unreadable by design. Details: [.docs/VERIFICATION.md → Agent sign-in](../../.docs/VERIFICATION.md#agent-sign-in).
- **Never commit `.planning/phases/bugs/` files** (gitignored; see [bug-logging.md](bug-logging.md)).
