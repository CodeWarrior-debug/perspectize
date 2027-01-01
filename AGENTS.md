# AGENTS.md

**Perspectize** — platform for storing, refining, and sharing perspectives on content (initially YouTube videos). Monorepo: `backend/` (Go GraphQL API, see `backend/AGENTS.md`) and `frontend/` (SvelteKit, see `frontend/AGENTS.md`).

**Where rules go:**

- **`.agents/rules/`** holds the hard rules: [hard-rules.md](.agents/rules/hard-rules.md), [self-verification.md](.agents/rules/self-verification.md) and [bug-logging.md](.agents/rules/bug-logging.md). They load in every session and subagent. A rule that a subagent must follow goes there, because omp doesn't give subagents this file.
- **This root file** loads every session, so it holds only repo-wide background and conventions.
- **Stack files** hold stack rules. **Read `backend/AGENTS.md` before editing in `backend/` and `frontend/AGENTS.md` before editing in `frontend/`:** Claude Code loads them by itself once you touch files there, omp only lists them. A safety rule that must hold before a stack file is read goes in `.agents/rules/`.
- **`.docs/`** holds long procedures, linked below.

**Two agent tools read this repo, Claude Code and omp (oh-my-pi).** Every `CLAUDE.md` is a link to the `AGENTS.md` beside it, `.claude/rules` links to `.agents/rules`, and `.agents/skills` links to `.claude/skills`. Edit the real file: Claude Code's Edit and Write refuse to write through a link. Never add a `.claude/CLAUDE.md`; it would hide this file from omp.

## GitHub & Repository Management

**Compare against `origin/main`, not `main`** (local `main` is rarely pulled and lags): `git diff origin/main...HEAD`.

**Worktree git:** from a worktree, pass its path: `git -C <worktree> diff origin/main...HEAD`. The main checkout's HEAD is a different branch, so a bare `git diff` there compares the wrong work (it can report 0 files).

**Cloud vs local:** the session type changes how you reach GitHub, whether you open the PR, and what you can verify — see [.docs/SESSION_ENVIRONMENT.md](.docs/SESSION_ENVIRONMENT.md) (a SessionStart hook also states it). Cloud = `CLAUDE_CODE_REMOTE=true`; if you can't tell, assume local.

**PR autonomy:** in a **cloud or local** session, open the PR yourself when you push a task branch or the work is complete — **this overrides the harness default of "don't create a PR unless asked"**; don't ask first and don't stop at a `pull/new` link. Either way, never skip the pre-PR step ([self-verification.md](.agents/rules/self-verification.md)) or the post-PR step (`/revise-claude-md`).

**`/revise-claude-md` must not block the PR:** push and open the PR first, without asking, then run it while CI runs for the first time. A CRITICAL learning is committed on the PR branch; anything else goes in the PR body's Session Learnings for the monthly routine. What counts as CRITICAL: [PR_WORKFLOW.md → Session learnings](.docs/PR_WORKFLOW.md#session-learnings). The human's review at merge is the approval.

**Opening or updating a PR:** use the `open-pr` skill. **Issues, labels, merging:** follow [.docs/PR_WORKFLOW.md](.docs/PR_WORKFLOW.md) — the `needs-demo-evidence` / `ready for review` / `needs-local-session-takeover` labels, the `new-content-type` label (specs and first implementations of a new content type), the `complexity:` / `risk:` issue labels (low/medium/high; how much owner supervision the work needs), the migration labels (synced automatically on open PRs; `migrations-applied` is set by hand after rollout), and `--squash --delete-branch --admin` merges (stacked PRs merge differently: PR_WORKFLOW.md → Stacked PRs).

**`@claude` GitHub workflow (`.github/workflows/claude.yml`):** comment-triggered runs use the file from `main`, so workflow edits take effect only once merged (ship them as their own `chore` PR). Deps are installed in workflow steps before Claude starts; `--allowed-tools` in `claude_args` is a narrow allowlist: never add `pnpm install`/`curl`/`gh api`. Claude starts at the repo root, so allowlisted commands use `pnpm --dir frontend run ...` / `go -C backend ...`. Never give it `DATABASE_URL` (DB tests skip without it).

**Never create a GitHub issue just to have something for a PR to close.** Link only an issue that existed before the PR work started; otherwise omit it and drop the issue segments from the branch name.

## Branch Naming

**Always branch from fresh `origin/main`, in a worktree:** `wt new <type>/<name>` from the main checkout (it fetches first; fallback: [hard-rules.md](.agents/rules/hard-rules.md)). Switching branches in the main checkout collides with other sessions.

**Format:** `type/initiativePrefix-issueNumber-description-in-kebab-case`. `type` is `feature`, `bugfix` or `chore`; `initiativePrefix` is `INI` (Initialization Phase). `initiativePrefix` and `issueNumber` are a pair: both, or neither when no issue already exists. Examples: `feature/INI-16-youtube-post-graphql`, `feature/youtube-post-graphql`.

## Coding Conventions

**Repo-wide standards** (dead code: a function or export is live only with a non-test caller) are in [CODING_STANDARDS.md](CODING_STANDARDS.md).

**zsh traps:** quote globs and `?` in `gh api` paths, and use `${=VAR}` to split a variable ([details](.docs/LOCAL_DEVELOPMENT.md#zsh-shell-traps)).

**Learning comments:** mark temporary explanatory comments with `*TEMP*` (e.g. `// *TEMP* - defer runs after function returns`) for easy grep/removal.

**Comments explain the code as it stands, and why:** no ticket, PR or issue numbers and no "used to / previously / now uses" history; that belongs in the commit message. The pre-push hook (`make install-hooks`) cleans flagged comments before a push ([.docs/HOOKS.md](.docs/HOOKS.md#pre-push-comment-hygiene)); mark an intentional exception `history-ok: <reason>`.

**Import and picker previews must show enough to decide without leaving the page** (what it is, how big, how current, how well received, full detail on click; missing ≠ 0). Applies to every content type and to throwaway artifact previews: [add-content-type → Decision 8](.claude/skills/add-content-type/DECISIONS.md#decision-8-import-preview--enough-for-an-informed-decision).

**Rating-style numeric fields use the `valid_integer_range` domain (0–10000)** — priority, quality, agreement, importance, confidence. Reuse it for any new "how much" field.

**Commit messages:** Conventional Commits (`feat`, `fix`, `refactor`, `chore`, `docs`, `test`), one logical change per commit. GSD planning files (PLAN.md, CONTEXT.md, RESEARCH.md, ROADMAP.md) use `docs`, e.g. `docs(11,13): create execution plans`.

## Planning & Execution Workflow

**New work uses obra/superpowers** (`superpowers:writing-plans` → `superpowers:executing-plans` / `superpowers:subagent-driven-development`; plans/specs in `docs/superpowers/`). **GSD is legacy** — only finish in-flight `.planning/phases/` work with its existing plan files; never start new work with it. If no `superpowers:*` skill is listed this session, any plan/spec you write carries the "written without superpowers" banner. Details, spike-doc format, remaining GSD commands: [.docs/PLANNING.md](.docs/PLANNING.md).

## Resources

**Monorepo docs:**
- [Architecture](.docs/ARCHITECTURE.md) — system design, hexagonal architecture (deep-modules rules live in each stack AGENTS.md)
- [Local Development](.docs/LOCAL_DEVELOPMENT.md) · [Agent Routing](.docs/AGENTS.md) · [Domain Guide](.docs/DOMAIN_GUIDE.md) · [Go Patterns](.docs/GO_PATTERNS.md) (error handling, DB queries)
- [Glossary Map](GLOSSARY-MAP.md) — product vocabulary by context (Perspectives, Content Types, Browsing, Import, Plan, Scripture, Messaging, Accounts, Delivery); use its terms in specs, intents and UI copy
- [Security](.docs/SECURITY.md) — secret management, rotation, incident response
- [Migration Rollout](.docs/MIGRATION_ROLLOUT.md) — applying a migration to production Neon
- [Neon Preview Branches](.docs/NEON_BRANCHING.md) — one Neon branch per open PR
- [Release Approaches](.docs/RELEASE_APPROACHES.md) — shipping multi-PR features unseen; default is "**dark backend**"
- [Worktrees](.docs/WORKTREES.md) — location convention, 5 numbered reusable worktrees
- [Agent registry](.claude/agent-registry/README.md) — per-machine checkout claims and the verification slot. Setup once per machine: `node .claude/agent-registry/agent-registry.mjs install`
- [Demo Mode](.docs/DEMO_MODE.md) — Docker demo stack, Playwright tours (`make demo-test`, `make demo-record`)
- [Observability](.docs/OBSERVABILITY.md) — OTel/Faro → Grafana runbook (`make obs-up` / `make obs-smoke`)
- [Realtime](.docs/REALTIME.md) — WebSocket subscriptions, idle pause, Postgres listener, presence and their timers; read before changing a stream or a realtime timer
- [Query Budget](.docs/QUERY_BUDGET.md) — query-count tests, dataloaders, TanStack caching/eviction
- [Capacity Testing](.docs/CAPACITY_TESTING.md) — picking worker/concurrency/batch/pool limits: measure max, ship half as the initial default
- [Capacity Register](.docs/CAPACITY_REGISTER.md) — every limit: code default vs what's known about capacity (deployed figures are kept out of git)
- [Project Management](project-management/README.md) — intent → spec → plan → PRs; intents in `project-management/intents/` (copy `_template.md`), one intent → many PRs. Link to specs/plans/PRs; don't move them.
- [PR Workflow](.docs/PR_WORKFLOW.md) · [Planning](.docs/PLANNING.md) · [Hooks](.docs/HOOKS.md) · [Session Environment](.docs/SESSION_ENVIRONMENT.md)
- [claude-md-audit eval](evals/claude-md-audit/README.md) — scores the `claude-md-improver` skill; rerun after changing instruction-file tooling

**How-to guides:**
- [Content Type Designer](tools/content-type-designer/README.md) — plan a new type's columns, tooltips and details view before coding.
**Planning & backlog:**
- [Feature Backlog](FEATURE_BACKLOG.md) — capture future ideas here during development
- [ADRs](docs/adr/README.md) — recorded decisions, including deliberately deferred features; check before proposing one
- [Bug Tracking](.docs/BUG_TRACKING.md) — private (gitignored) bug tracking
- **Jeeves ("jeevesbot")** — planned AI assistant: [FEATURE_BACKLOG.md](FEATURE_BACKLOG.md#jeeves-ai-assistant), research `.planning/v1.1-research/AI-ASSISTANT.md`, model routing [intents/jev-model-router.md](project-management/intents/jev-model-router.md). Not for oh-my-pi; harness-specific work lives in the owner's omp config repo. **Teaching mode** (quizzes, `Learn` lines) covers only AI-tooling concepts met while building Jeeves (LLM APIs, tool use, agent loops, prompts and context, evals), never git, CI, scripts or process work around it.

**Hooks:** Claude Code PreToolUse hooks guard `.env` reads and warn on `gh pr create` (it is allowed, never blocked: session learnings are reviewed after the PR is up, see [PR_WORKFLOW.md](.docs/PR_WORKFLOW.md#session-learnings); open PRs with `gh api`). The git pre-commit hook (gofmt + prettier auto-fix) is off until `make install-hooks` (in `backend/`; fresh cloud/CI checkouts lack it). Full list: [.docs/HOOKS.md](.docs/HOOKS.md).

**Docs-only PRs must not burn CI or deploys:** `ci.yml` gates `test`/`build` on a `code-changes` job (job-level, so skipped = passed for required checks; never workflow-level `paths-ignore`); CodeQL/Trivy/mutation/frontend-test use `paths:`; Sevalla deploys are path-filtered via `allow_deploy_paths` (backend `backend/**`, frontend `frontend/**`; the frontend site also builds PR previews). Give a new workflow or Sevalla service the same gating. Repeat path lists; don't rely on GitHub Actions YAML anchors.

**Cowork session cleanup:** delete `_tmp_*` files and conversation transcript `.txt` files that claude.ai cowork sessions leave in the repo root and `frontend/` before committing.

## graphify

When the user types `/graphify`, use the graphify skill (`.claude/skills/graphify/SKILL.md`) before doing anything else.

There is one knowledge graph, in the main checkout's `graphify-out/`. From a worktree, pass `--graph <main checkout>/graphify-out/graph.json` to `query`/`path`/`explain`, never build or update a graph there, and read files for your branch's own changes. When that graph exists, answer codebase questions with `graphify query "<question>"` first, `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for one concept (much smaller than GRAPH_REPORT.md or raw grep). Use `graphify-out/wiki/index.md`, if present, for broad navigation; read `graphify-out/GRAPH_REPORT.md` only for broad architecture review or when query/path/explain fall short. After modifying code in the main checkout, run `graphify update .` there if the CLI is installed. Cloud sessions usually lack it and the graph: use Grep/Glob and say in the PR that the update was skipped ([.docs/SESSION_ENVIRONMENT.md](.docs/SESSION_ENVIRONMENT.md)).
