---
name: open-pr
description: Use when pushing a finished Perspectize branch, opening its pull request, or updating its body or labels. Not for merging (low-risk-merge), stacked PRs (gh-stack), or capturing demo evidence (pr-verification).
---

# Open a Perspectize PR

When to open one: [PR autonomy](../../../AGENTS.md#github--repository-management). Whether this session is cloud or local: [session environment](../../../.docs/SESSION_ENVIRONMENT.md).

Run each command as its own Bash call. Work from your task branch's checkout.

## 1. Self-verify

Run the relevant subset of [Self-Verification](../../../.agents/rules/self-verification.md) and report the output summary.

Check the branch with `git branch --show-current`: it follows [Branch Naming](../../../AGENTS.md#branch-naming) and is neither `main` nor `wt/<n>`. Compare with `git diff origin/main...HEAD`.

For a frontend PR assembled out of order, read the preview rule under [CI](../../../.docs/PR_WORKFLOW.md#ci) before the first push.

If the branch belongs to a plan with an ID (commits like `feat(26-01): ...`), run `node .claude/skills/track-work/track.mjs check`. When this PR finishes the plan, commit its summary first ([track-work](../track-work/SKILL.md)).

**Done when:** every applicable check passes, the work is committed and the summary is reported.

## 2. Pick the template

Choose by the PR's conventional-commit type:

| Commit type | Template |
|---|---|
| `feat` | [feature.md](../../../.github/PULL_REQUEST_TEMPLATE/feature.md) |
| `fix` | [bugfix.md](../../../.github/PULL_REQUEST_TEMPLATE/bugfix.md) |
| `chore` / `build` / `ci` / `refactor` / `test` | [chore.md](../../../.github/PULL_REQUEST_TEMPLATE/chore.md) |
| `docs` | [docs.md](../../../.github/PULL_REQUEST_TEMPLATE/docs.md) |

PRs are created through the API, so GitHub's template picker never runs.

**Done when:** you have read the matching template file.

## 3. Write the body

Write it to a file in your scratchpad, following the template's sections.

**QA Acceptance Criteria (`feat` / `fix`).** A human QA tester works from this table. Write numbered, user-observable When / Then rows (what to do in the app, then what they should see), including negative cases (e.g. "another user's perspective shows no delete option"). No unit-test names or internals. Leave **Result** and **Notes** blank: QA marks pass or fail. Never pre-fill a Result, even when automated tests cover the row.

**Linking issues.** `Closes #n` closes the issue on merge. On a partial fix use `Refs #n`, unless every item under the issue's Expected section is covered; otherwise the issue has to be reopened by hand. Link only an issue that existed before the work started; with none, delete the template's `Closes` line.

**Non-public information.** The repo is public. Keep local paths, email addresses, private URLs, database hosts and account details out of the body, including inside pasted command output. Where a section needs one, write `REDACTED`.

**Cloud work left for a local session.** List it as a checklist and link the originating session ([takeover label](../../../.docs/PR_WORKFLOW.md#needs-local-session-takeover-label)).

**Done when:** the file fills every section that applies, with no leftover placeholders except Demo (step 4) and Session Learnings (step 8).

## 4. Decide the Demo state

Apply the [Demo requirement](../../../.docs/PR_WORKFLOW.md#demo-requirement-ready-for-review) to the actual diff. Capture evidence with the `pr-verification` skill; upload and embed it per [EVIDENCE.md](../pr-verification/EVIDENCE.md).

**Done when:** the body holds qualifying evidence or a specific reason none is needed, or you have decided on `needs-demo-evidence`.

## 5. Push and create

```bash
git push -u origin <branch>
```

Local:

```bash
gh api repos/CodeWarrior-debug/perspectize/pulls -f title="<title>" -F body=@<file> -f head="<branch>" -f base="main" --jq '.number, .html_url'
```

`gh pr create` fails with the Projects Classic deprecation.

- **Cloud:** `gh` is unavailable. Use the GitHub MCP `create_pull_request` tool.
- **Local `gh` not authenticated:** push, then give the user the title and body as copyable text to create the PR with the GitHub UI button. For an update, output the new title and body the same way.

**Updating a body later** (`gh pr edit` fails too): save the current one, edit the file, then send it back. The PATCH replaces the whole body. In a cloud session use the GitHub MCP pull-request update tool.

```bash
gh api repos/CodeWarrior-debug/perspectize/pulls/<n> --jq .body > <file>
gh api repos/CodeWarrior-debug/perspectize/pulls/<n> -X PATCH -F body=@<file>
```

**Done when:** you have the PR number and URL.

## 6. Set creation-time labels

```bash
gh api repos/CodeWarrior-debug/perspectize/issues/<n>/labels -f "labels[]=<label>"
```

In a cloud session use the GitHub MCP `issue_write` tool; its `labels` field replaces the whole set, so pass the existing labels too.

Add each that applies, reading its definition first:

- [`needs-demo-evidence` or `ready for review`](../../../.docs/PR_WORKFLOW.md#demo-requirement-ready-for-review), never both
- [`needs-local-session-takeover`](../../../.docs/PR_WORKFLOW.md#needs-local-session-takeover-label)
- [`new-content-type`](../../../.docs/PR_WORKFLOW.md#new-content-type-label)

Don't set `migrations-unapplied` or `check-migration-number-before-apply` by hand on an open PR; a workflow syncs them ([migration labels](../../../.docs/PR_WORKFLOW.md#migration-labels)).

**Done when:** the PR's labels match its state.

## 7. Release the worktree slot

If the branch is in a numbered slot, run:

```bash
bash .claude/scripts/release-slot.sh <n>
```

Keep the branch checked out instead while it is a stacked or integration base that later branches build on. For follow-up fixes (CI, review comments, a CRITICAL learning), re-attach the branch: see [releasing after the push](../../../.docs/WORKTREES.md#numbered-reusable-worktrees-for-claude-code-sessions).

**Done when:** the script reports the slot freed, or you can say why it stays occupied.

## 8. Handle session learnings

While CI runs for the first time, run `/revise-claude-md` and follow [Session learnings](../../../.docs/PR_WORKFLOW.md#session-learnings): commit and push CRITICAL ones on the PR branch, and put the rest in the body's **Session Learnings** section.

**Done when:** that section lists the learnings or says "None", and any CRITICAL commit is pushed.
