# Planning & Execution Workflow

Details behind the two-line summary in the root [AGENTS.md](../AGENTS.md).

**Superpowers plans and builds** (plugin enabled in `.claude/settings.json`): `superpowers:writing-plans` (or its brainstorming/spec-writing counterparts), then `superpowers:executing-plans` / `superpowers:subagent-driven-development`.

**`track-work` gives every plan an ID and a status** ([skill](../.claude/skills/track-work/SKILL.md)). Phase `26`, plan `26-01`, task `26-01-T3`. It overrides Superpowers' default location: plans go to `.planning/phases/26-slug/26-01-PLAN.md`. Specs stay in `docs/superpowers/specs/`. Plans written before January 2027 stay in `docs/superpowers/plans/`, without IDs; don't move or renumber them. For the plan format, see `docs/superpowers/plans/2026-12-06-library-timing-flag.md`.

**Status changes when a PR merges.** The PR that finishes a plan commits its `-SUMMARY.md`. Nothing else marks a plan done: no hook, no bot, and not the plan's checkboxes.

**Intents come before specs.** For work big enough to need a spec, write the "why" first as `project-management/intents/<feature>.md` (copy `_template.md`) and get the user's sign-off before starting the spec. The spec links back to its intent; one intent usually fans out into several plans/PRs. Convention and rationale: [project-management/README.md](../project-management/README.md).

**Lightweight spike/research docs** (pre-planning, not meant for autonomous execution — e.g. a cost/feasibility writeup before committing to a real plan) also live in `docs/superpowers/specs/`, dated like plans/specs, but state "Status: spike, not a superpowers plan" up top instead of a sub-skill header. Link them from `.planning/ROADMAP.md` at the relevant phase so they aren't orphaned.

**Optional/unscheduled roadmap items:** write a superpowers spec (`docs/superpowers/specs/YYYY-MM-DD-<name>-design.md`, `Status: optional roadmap item — unscheduled`, no plan file) + a short [FEATURE_BACKLOG.md](../FEATURE_BACKLOG.md) entry linking it. Don't add a phase to `.planning/ROADMAP.md` until the work is scheduled.

**Superpowers unavailable this session?** Check the session's available-skills listing for `superpowers:*` entries before claiming to follow this workflow. If no `superpowers:*` skill is listed (plugin not loaded/connecting in this environment), any plan/spec/spike doc written anyway must say so at the top — `⚠️ Written without superpowers loaded — a superpowers-enabled session should review via writing-plans before this is executed` — so a later session with superpowers actually available knows to validate/regenerate it rather than trusting it as already vetted.

**GSD reports on `.planning/`; it does not plan or build here.** Each machine installs it from the owner's agent setup repo, not from this one, and shows only its tracking and analysis skills: `/gsd-progress`, `/gsd-stats`, `/gsd-health`, `/gsd-map-codebase`, `/gsd-phase`, `/gsd-new-milestone`, `/gsd-complete-milestone`, `/gsd-milestone-summary`, `/gsd-review-backlog`, `/gsd-docs-update`. Where they suggest `/gsd-plan-phase` or `/gsd-execute-phase`, use Superpowers. Cloud sessions don't have GSD; `track-work` works there without it. Never run GSD's own installer against this repo.

**Plans from the GSD days** (phases up to 25) keep their numbers and files. Finish one from its existing plan with `superpowers:executing-plans` rather than replanning it.

## Suggested subagent types

When a plan has tasks that fit a project agent (roster: [AGENTS.md](AGENTS.md)),
tag the task with a **suggestion** line under its heading:

```markdown
### Task 3: Add visibility filter to GormPerspectiveRepository.List

**Suggested subagent:** `go-backend` (review: `code-reviewer`)
```

It is a suggestion, not a requirement. The executing skill
(`superpowers:subagent-driven-development` / `executing-plans`) keeps control
of how each task is dispatched. For each tagged task it picks one of:

1. **Dispatch the agent directly** (`subagent_type: go-backend`). This is the
   default when the task fits the agent's description and needs no special
   framing.
2. **Use the agent as a reference.** Dispatch its own implementer or reviewer
   prompt, but read `.claude/agents/<name>.md` first and carry over the parts
   that apply: the "read first" files, the hard rules (for example,
   `db-migration`'s never-apply rule), the process steps and the verification
   commands.
3. **Ignore it** when the task turned out not to fit (for example, a
   `go-backend` task that grew into frontend code). Note that in the task's completion notes.

Guidelines for plan writers:

- Tag only where an agent clearly fits. Leave the line off docs-only and
  cross-stack tasks rather than forcing one stack's agent onto them.
- Never tag a task with an agent that lacks the tools it needs. `code-reviewer`
  is read-only, so it is a review suggestion, not an implementer.
- Any task that touches `backend/migrations/` should carry `db-migration` as at
  least a reference, so its never-apply rule reaches whoever executes it.
- The older `**Subagent type:**` label (see
  `2026-09-05-postgres-auth-test-coverage-plan.md`) means the same thing; new
  plans use `**Suggested subagent:**`.
