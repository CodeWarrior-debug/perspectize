---
alwaysApply: true
---

# Hard rules

- **No chained bash commands:** run each shell command as its own Bash tool call, never joined with `&&`. Chained commands don't match permission allow-list patterns and block on approval prompts. Applies to all agents and subagents.
- **Never run `make migrate-up` / `make migrate-down` (or `migrate ... up/down`)** during dev or verification — `DATABASE_URL` is the **shared Neon database**. Migrations are written and reviewed only, then applied manually per environment at rollout. Details and numbering: `backend/AGENTS.md` → Migrations.
- **Worktrees use the numbered slots `.claude/worktrees/1`–`5`, never a named or random one:** no `EnterWorktree` with a `name`, no `git worktree add` elsewhere (a hook denies both). Each slot rests on a never-pushed home branch `wt/<n>`: create a slot with `.claude/scripts/new-worktree.sh wt/<n> <n>`, branch your task from `origin/main` inside it (`checkout --no-track -b`), enter it by `path`, and right after you push and open the PR run `bash .claude/scripts/release-slot.sh <n>` (frees the slot and deletes the local task branch; re-attach for follow-ups with `checkout --no-track -b <branch> origin/<branch>`). Remove any other worktree you create when done. Details: [.docs/WORKTREES.md](../../.docs/WORKTREES.md).
- **Sign in only as the agent test user, and only through the sign-in scripts** (local sessions; `http://localhost:5173` and PR commit previews): never type or read credentials yourself, never production or the dev/staging site. If a script can't do it, ask the human. `.env*` files (except `.env.example`) are unreadable by design. Details: [.docs/VERIFICATION.md → Agent sign-in](../../.docs/VERIFICATION.md#agent-sign-in).
- **Worktrees live only under `.claude/worktrees/`** — never a scratchpad, `/tmp` or sibling folder. Create with `.claude/scripts/new-worktree.sh <branch> [name]` or `EnterWorktree`. Whoever creates one removes it when done (push or discard its work first). `worktree-guard.sh` denies the rest; `bash .claude/scripts/worktree-report.sh` lists strays. Details: [.docs/WORKTREES.md](../../.docs/WORKTREES.md).
- **Worktrunk (`wt`) is on trial:** use it only when the owner asks for it on a task; otherwise the numbered slots above apply. In a trial task, `wt new <type/name>` and `wt done <branch>` replace the slot steps. Rules and status: [.docs/WORKTRUNK_MIGRATION.md](../../.docs/WORKTRUNK_MIGRATION.md).
- **Never commit `.planning/phases/bugs/` files** (gitignored; see [bug-logging.md](bug-logging.md)).
