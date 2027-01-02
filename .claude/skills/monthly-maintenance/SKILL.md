---
name: monthly-maintenance
description: Run the monthly repo maintenance routine (merged-branch cleanup, dependabot/security PR merges, harvesting merged-PR learnings and follow-ups, graphify update, gsd map-codebase refresh, Jeeves app guide drift check, bundle size + lines-of-code measurement, video-capture demo tool compaction). Use when prompted by the SessionStart monthly-routine check, or when the user asks to "run the monthly routine" / "run monthly maintenance".
model: sonnet
---

# Monthly Maintenance Routine

This routine is normally triggered by a SessionStart hook (`.claude/hooks/monthly-routine-check.sh`) once at least 10 merges have landed on `main` since the last recorded run. It can also be run manually by invoking this skill.

The run log lives in [ROUTINES.md](../../../ROUTINES.md) at the repo root — record every run there (append a row), even a partial or skipped one. Do not put task details in ROUTINES.md; it only tracks date/completed/comments.

## Steps

1. **Confirm scope with the user** before making changes — this routine touches branches and merges PRs. A quick one-line heads-up is enough ("Running monthly maintenance: cleaning merged branches, merging dependabot/security PRs, updating graphify, re-running gsd map-codebase — proceeding unless you'd like to skip any of these").

1b. **Clean up worktrees first** (a branch checked out in a worktree cannot be deleted in step 2).
   - Run `bash .claude/scripts/worktree-report.sh` (read-only).
   - REMOVABLE: show the list; on the user's yes, run each printed line as its own command.
   - MERGED-DIRTY, NO-PR, OUT-OF-PLACE: summarise to the user and remove none. A NO-PR worktree may hold the only copy of its commits; pushing it as `<branch>-followup` is the user's call.
   - OPEN-PR: leave alone.

2. **Delete merged branches (local + remote).**
   - `git fetch origin --prune`
   - List branches already merged into `origin/main`: `git branch -r --merged origin/main` (exclude `origin/main` itself and any branch someone is actively working on).
   - For each merged remote branch, delete it: `git push origin --delete <branch>`.
   - Delete the corresponding local branches: `git branch -d <branch>` (use local `git branch --merged main` to find them).
   - Skip any branch you're not confident is safe to delete (ask the user rather than guessing).

3. **Merge dependabot / security PRs.**
   - `gh pr list --search "author:app/dependabot"` and check for any other security-labeled PRs (e.g. `gh pr list --label security`).
   - For each, confirm CI is green (`gh pr checks <number>`), then merge per the repo's standard merge preferences: `gh pr merge <number> --squash --delete-branch --admin`.
   - Do not merge a PR with failing checks or merge conflicts — flag it for the user instead.

3b. **Collect Session Learnings from merged PRs.**
   - List PRs merged since the last run (date in [ROUTINES.md](../../../ROUTINES.md)): `gh pr list --state merged --search "merged:>=YYYY-MM-DD" --json number,title,body --limit 100`.
   - Extract each body's `## Session Learnings` section (skip "None"/empty). These are the non-critical learnings; CRITICAL ones were already committed on their PR branch ([definition](../../../.docs/PR_WORKFLOW.md#session-learnings)).
   - De-duplicate, then apply the ones still worth keeping to the right AGENTS.md or `.docs/` file (root AGENTS.md only for repo-wide rules), and list what was applied or dropped in the routine's PR body.

3c. **Harvest merged PRs with the script** (extends 3b: run it instead of extracting Session Learnings by hand, and it also surfaces what 3b doesn't).
   - PR bodies carry Session Learnings, Follow-up Steps checkboxes, QA tables and Known gaps that get lost after merge. Find the last run date from the most recent row of [ROUTINES.md](../../../ROUTINES.md) (use the first day of that row's month if only Month-Year is recorded).
   - Run `python3 .claude/skills/monthly-maintenance/harvest-prs.py --since <last run date> --md`. Optionally save open issues first (`gh issue list --state open --json number,title > /tmp/issues.json`) and add `--issues /tmp/issues.json` so already-filed items are marked "possibly tracked". `FEATURE_BACKLOG.md` is checked automatically. The script is read-only: it lists items (Session Learnings with applied / partial / not found against the AGENTS.md files, unchecked `- [ ]` items, QA rows with no Result, Known gaps) and a suggested home for each.
   - Paste the digest into the routine's PR body, then present the items to the user and act only on approval: no GitHub issue created just to close it in a PR, no AGENTS.md edits without approval, and private bug details go only in the gitignored `.planning/phases/bugs/BACKLOG.md`. Labels on merged PRs are not followed up ([why](../../../.docs/PR_WORKFLOW.md#labels-on-merged-prs)).
   - Tests: `python3 -I -m unittest discover -s .claude/skills/monthly-maintenance -p "test_harvest_prs.py"` (local fixtures, no GitHub calls).

4. **Update graphify.**
   - `graphify update .` in the main checkout (AST-only refresh, no API cost) to keep the shared knowledge graph current. Set `GRAPHIFY_NO_BACKUP=1` to skip dated copies. A pipx install needs `pipx inject graphifyy tree-sitter-sql` or `.sql` files add nothing; a new `.graphifyignore` entry also drops its existing nodes.

5. **Re-run `gsd:map-codebase`.**
   - Invoke the `gsd:map-codebase` command/skill to refresh `.planning/codebase/` docs.

5b. **Check the Jeeves app guide for drift** (report only; never rewrite an area without the owner's yes).
   - Guard: `git ls-tree origin/main --name-only -- ai-tooling/appguide`. Empty output means the guide is not on `main` yet: write "guide not on main" in the routine's Comments and skip the rest of this step.
   - Run `go test ./appguide/...` in `ai-tooling/` (from a checkout that has the guide). A failure is definite drift (for example a cited `Source` file was deleted).
   - For each area in the index of `ai-tooling/appguide/guide/README.md`, list the commits since its **Verified at** commit that touched its `Source` files: `git log --oneline <Verified at sha>..origin/main -- <Source paths>` (read the paths from the `**Source:**` lines of `ai-tooling/appguide/guide/<slug>.md`). Any output flags the area; so does a `—` in **Verified at**, and so does a sha that git cannot resolve.
   - List the routes under `frontend/src/routes/` and the `navLinks` in `frontend/src/lib/components/Header.svelte` that no area's `**Route:**` line names (a child route counts as named when its parent is, except that `/` never names the other routes). A page that an area cites only in `Source` does not count as covered. They are candidates for new guide areas.
   - Present the flagged areas and uncovered routes. Only on the owner's yes, refresh the flagged areas with the closed loop in [the refresh design](../../../docs/superpowers/specs/2026-11-14-app-guide-refresh-design.md) (a fresh writer, lint, then an independent verifier per area, at most 3 rounds), update their **Verified at**, and paste the summary into the routine's PR body.
   - An empty `git log` is not proof an area is current: a change in a file that a `Source` file imports but does not list, or in the backend, never shows up. The verifier's read of the code is the real check.

6. **Check dependency freshness.**
   - Frontend: `npx npm-check-updates` in `frontend/`, refresh [FRONTEND_DEPENDENCY_ANALYSIS.md](FRONTEND_DEPENDENCY_ANALYSIS.md) with current findings.
   - Backend: `go list -m -u -f '{{if not .Indirect}}{{if .Update}}{{.Path}} {{.Version}} -> {{.Update.Version}}{{end}}{{end}}' all` in `backend/` (empty output = all direct deps current; an `and .Indirect .Update` template silently prints nothing), refresh [BACKEND_DEPENDENCY_ANALYSIS.md](BACKEND_DEPENDENCY_ANALYSIS.md).
   - Frontend CVE overrides live only in `frontend/pnpm-workspace.yaml` (never `package.json` `pnpm.overrides`); run `pnpm audit` (full tree) to find them. Also list the exact (non-caret) pins in `overrides:`: `awk '/^overrides:/{f=1;next} /^[^ #]/{f=0} f' frontend/pnpm-workspace.yaml | grep -E ':\s*[0-9]+\.[0-9]+\.[0-9]+$'`. A pin whose reason has ended (see `.claude/skills/fix-dependency-cve/GOTCHAS.md`) blocks later bumps, so drop it and let the bump through.
   - **TypeScript 6 removal check:** TypeScript 6 stays installed for the tools that cannot take TypeScript 7 yet (see the note in `frontend/AGENTS.md`); also check `npm view @typescript-eslint/parser@latest peerDependencies.typescript`. Run `npm view svelte-check@latest version peerDependencies.typescript` and `npm view @sveltejs/kit@latest peerDependencies.typescript`. Removal is ready only when the latest `svelte-check` accepts TypeScript 7 on its own: on a scratch branch, remove `typescript` 6.x and run `pnpm run check`; it must pass without the `ts-version-check` error. If it does, open a chore PR: drop 6.x, install TypeScript 7 as `typescript`, drop `--tsgo` only if the check still passes without it, and update the `frontend/AGENTS.md` note. If not, record "TS6 still required by svelte-check <version>" in the routine's Comments. Peer warnings from `@sveltejs/kit` or `@sveltejs/acorn-typescript` alone do not block removal.
   - Root `README.md`: check its Tech Stack and Prerequisites version claims (Go, Node, pnpm, PostgreSQL) against `backend/go.mod`, `.github/workflows/ci.yml` (Node, Postgres, pnpm) and the Dockerfiles, and fix any that drifted.
   - Patch/minor bumps with no known breaking changes can be applied directly (verify with `go build`/`go test` or `pnpm run test:run` per the [self-verification rule](../../../.agents/rules/self-verification.md)). Majors — especially interdependent ones (e.g. Vite + its Svelte plugin + Vitest) — get flagged in the doc for a follow-up PR rather than bundled into this routine's commit.

6b. **Dead-code sweep.**
   - Run `make -C backend deadcode` and `pnpm --dir frontend run lint:unused`. The rule is in [CODING_STANDARDS.md](../../../CODING_STANDARDS.md#dead-code): a function or export is live only with a non-test caller.
   - Triage the output in one PR: delete the dead code, or add a deliberate keep to the tool's ignore list with a reason. Never keep code alive by adding a test caller.
   - Both tools are report-only and there is no CI job; this step is the only enforcement. Record the counts (backend functions, frontend unused files/exports) in the routine's PR body.

6c. **Audit the instruction files.**
   - Invoke the `custom-claude-improver` skill with the Skill tool. Run it every time: `/revise-claude-md` captures session learnings and does not replace it.
   - Put its scores, instruction counts and recommendations in the routine's PR body. Edit instruction files only on the user's approval, queued with the other end-of-run decisions.
   - If the skill is not listed in the session, record that in the routine's Comments.

7. **Measure app bundle size and speed.**
   - `pnpm run build` in `frontend/` (static adapter → output in `frontend/build/`).
   - Record total size of `frontend/build/` (`du -sk frontend/build`) and of the client JS/CSS in `frontend/build/_app/immutable/` (raw and gzipped: e.g. `find frontend/build/_app/immutable -name '*.js' -exec cat {} + | wc -c` and the same piped through `gzip -c | wc -c`; repeat for `*.css`).
   - List the 5 largest chunks (`find frontend/build/_app/immutable -type f -exec du -k {} + | sort -rn | head -5`) and name what's in them (AG Grid, TanStack, Clerk, etc.) so growth is attributable.
   - Compare against the previous month's row in [ROUTINES.md](../../../ROUTINES.md) (Bundle column); flag any >10% growth in total or gzipped JS for the user. Compare gzip numbers only when both builds were measured the same way.
   - Optional backend: size of the compiled server binary (`go build -o /tmp/server ./cmd/server` in `backend/`, then `ls -l`), recorded but not compared unless it jumps notably.
   - **Speed (Lighthouse):** with the build in place, run `pnpm run perf:lighthouse` in `frontend/` (3 runs per route, config in `lighthouserc.cjs`). Report the median performance score, FCP, LCP, TBT, and CLS for `/` and `/discover`, pulled from `frontend/perf/lighthouse/results/*-report.json`. Flag a performance score drop of 5+ points or LCP growth of 15%+ against last month. `/messages` is auth-gated, so it only measures the logged-out view. In a cloud/root container Chrome refuses to start without `--no-sandbox`: run `CHROME_PATH=/opt/pw-browsers/chromium-1194/chrome-linux/chrome pnpm exec lhci autorun --collect.settings.chromeFlags="--no-sandbox --headless=new" --collect.url=http://localhost:4173/ --collect.url=http://localhost:4173/discover` instead. Numbers from a cloud container are only comparable to other cloud-container runs.
   - Cloud Lighthouse shortcut: `pnpm exec vite preview --port 4173` in the background, then `lhci collect --url=... --settings.chromeFlags="--no-sandbox --headless=new"`. Don't `pkill -f "vite preview"` in the same Bash call (it kills the shell); delete `frontend/.lighthouseci` afterward.
   - Cloud limitation: `git push origin --delete` returns 403 through the proxy, so remote merged-branch deletion (step 2) must be deferred to a local session.
   - Backend latency (k6, `backend/perf/k6/`) needs a running server plus database, so it is local-only; note it as skipped in a cloud run. Never start that local server against production: startup recovery writes to the database.

8. **Count files, lines of code and tokens.**
   - Run `python3 .claude/skills/monthly-maintenance/codebase-metrics.py --md` (drop `--md` for plain text). It reports files, lines, bytes and estimated tokens (bytes/4) for the repo total, `backend/`, `frontend/`, `.claude/` and every other top-level folder, using `git ls-files` and excluding lockfiles, generated code, binaries and bulk data (`*.tsv`). Add folders to `FOLDERS` in the script when they become worth tracking.
   - The script is hand-rolled (no `cloc`/`tokei`/`scc` installed in cloud containers). Keep it until a standard tool is judged better; if switching, keep the exclusion list and the bytes/4 token estimate so history stays comparable.
   - Note that `.claude/` includes the vendored GSD subset, so its size is mostly not hand-written.
   - Record total files / LOC / tokens in ROUTINES.md and paste the full table into the routine's PR body, with notable deltas versus last month.

9. **Compact the video-capture demo tools.**
   - This tool lives outside the repo at `~/.claude/tools/video-capture/` (global, not git-tracked) — see its `README.md` for the recorder-etiquette lifecycle (reuse → copy-and-adapt into `demos/<name>/` → promote).
   - List `demos/*` and skim each directory. For each one, check whether its one-off scenario has proven reusable (recorded more than once, or the PR/feature it was built for has shipped and the flow is generic): if so, **promote** it — merge the scenario branch into the shared `record-clip.mjs` (following its existing `if (SCENARIO === '...')` pattern) and delete the demo copy.
   - Flag (don't silently delete) any demo directory with multiple near-duplicate scripts recording the same flow (e.g. a `.snapshot.mjs` variant alongside the original) — ask the user which to keep before consolidating.
   - Delete demo directories/scripts that were genuinely throwaway (one-off clip for a since-merged PR, never reused) — but never delete a shared file (`record-clip.mjs`, `checks/*`) without the user's explicit go-ahead.
   - Keep the "Recorders index" table in `README.md` in sync with whatever remains after promotion/deletion.
   - Prune stale clips in `~/Downloads/screenshots/sv-*.mp4|png` — cross-check against currently open PRs (`gh pr list`) and delete clips for PRs that have since merged or closed.

10. **Record the routine's own cost.**
   - Run `python3 .claude/skills/monthly-maintenance/session-cost.py --md` last, in the session that ran the routine. It reads the session transcript and reports model turns, wall-clock and active time, and exact input/output/cache token usage (from the transcript's `usage` blocks, not an estimate). Paste the table in the PR body.
   - Wall-clock includes time idle waiting on the user; active time drops gaps over 10 minutes. Subagent usage is only counted if it appears in the same transcript.

11. **Record the run in ROUTINES.md.**
   - Append a row: `| <Month-Year> | Y | <bundle size + speed> | <files / LOC / est. tokens> | <routine duration + tokens used> | <one-line summary — branches deleted, PRs merged, anything skipped> |`
   - If the routine was only partially completed (e.g. user deferred a step), mark `Completed` as `N` and explain why in Comments — a future session can pick it up, and the 10-merges gate won't re-trigger prematurely since the row already exists for that month.

## Notes

- No chained bash commands (`&&`) — run each command as a separate step.
- This routine is additive/cleanup only — it should never force-push, rewrite history, or delete a branch that isn't confirmed merged.
