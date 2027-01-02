---
name: fix-dependency-cve
description: Use when a Trivy or `pnpm audit` check is red, a dependency CVE needs remediating, many Dependabot PRs are red at once, or a lockfile fails pnpm's minimumReleaseAge policy.
---

# Fix a dependency CVE

The CI gate is [trivy.yml](../../../.github/workflows/trivy.yml). It fails on HIGH or CRITICAL findings that have a released fix. Scanner details and pitfalls are in [GOTCHAS.md](GOTCHAS.md).

## 1. Work out which case this is

Read the failing step's log. For a red PR, the findings table is in the first Trivy step.

| Symptom | Path |
|---------|------|
| Every Dependabot PR is red on "Trivy vulnerability scan" | The CVE is already on `main` ([gotcha 9](GOTCHAS.md#9-every-dependabot-pr-red-on-trivy-vulnerability-scan--a-cve-already-on-main)). Fix it once on `main`, steps 2-7. |
| One PR is red | Run steps 2-3. If `main` has the finding, fix it on `main`. If not, the PR introduced it: fix it on that PR's branch. |
| `pnpm audit` is red, or a CVE needs remediating with no red PR | Steps 2-7. |
| `ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION` | A release-timing block, not a CVE. Follow [gotcha 7](GOTCHAS.md#7-pnpms-minimumreleaseage-blocks-freshly-published-transitive-deps), then step 6. |
| `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH` | Overrides have drifted: [gotcha 5](GOTCHAS.md#5-prefer--over--in-pnpm-overrides). |

Done when you can name the path.

## 2. Start from fresh `origin/main`

Work in your own worktree ([hard rules](../../../.agents/rules/hard-rules.md)) on a `chore/` branch cut from `origin/main`. Old checkouts report findings that `main` has already fixed.

Done when the branch is at `origin/main` (or at the PR branch, for a PR-only finding).

## 3. Reproduce locally

Scan the lockfiles directly, never the repo root ([gotcha 8](GOTCHAS.md#8-a-repo-root-trivy-scan-also-walks-claudeworktrees)). Run from the worktree root, one command per call:

```bash
trivy fs backend/go.mod --severity HIGH,CRITICAL --scanners vuln --ignore-unfixed --exit-code 1
```

```bash
trivy fs frontend/pnpm-lock.yaml --severity HIGH,CRITICAL --scanners vuln --ignore-unfixed --exit-code 1
```

For the frontend dependency paths, also run `pnpm --dir frontend audit --prod` ([gotcha 3](GOTCHAS.md#3-pnpm-audit--what-trivy-sees--use---prod)). A clean audit does not clear a Trivy finding ([gotcha 4](GOTCHAS.md#4-different-scanners-use-different-databases)).

If these scans are clean but CI is red, read the CI table for the target file: CI scans the whole repo, including for secrets. If `trivy` is missing, or `trivy --version` differs from the workflow's `version:`, install that version ([scanner setup](GOTCHAS.md#the-scanner-setup)) and use `/tmp/trivy-bin/trivy` in these commands.

Done when you can name each package, its installed version and its fixed version.

## 4. Bump or override

**Go:**

```bash
go -C backend get <module>@<patched-version>
```

```bash
go -C backend mod tidy
```

**Frontend direct dependency:** raise its range in `frontend/package.json`.

**Frontend transitive dependency:** add or raise an entry under `overrides:` in [pnpm-workspace.yaml](../../../frontend/pnpm-workspace.yaml), never in `package.json` ([gotcha 5](GOTCHAS.md#5-prefer--over--in-pnpm-overrides)).

Then run `pnpm --dir frontend install`. If the patched release is under 24 hours old, the install refuses it: wait for it to age and leave the policy as is ([gotcha 7](GOTCHAS.md#7-pnpms-minimumreleaseage-blocks-freshly-published-transitive-deps)).

Findings with no patched release do not fail the gate, and these scans hide them. If `pnpm audit` or the Security tab reports one, record it under [known unfixable findings](GOTCHAS.md#known-unfixable-findings).

Done when the manifest and lockfile both show the patched version.

## 5. Rescan

Repeat step 3's Trivy commands, plus whichever other scanner reported the finding.

Done when both Trivy scans exit 0 with zero HIGH and zero CRITICAL, and the reported finding is gone.

## 6. Build and test

```bash
go -C backend build ./...
```

Before any Go test, run:

```bash
test -n "$DATABASE_URL"
```

Exit 0 means it **is** set, and integration tests write to whatever it names. Never run them against the shared Neon database: use a throwaway database ([backend testing](../../../backend/AGENTS.md#testing)) or leave Go tests to CI. Exit 1 means it is unset.

```bash
go -C backend test ./...
```

```bash
pnpm --dir frontend run test:run
```

Done when the build and each test run you were able to do pass, and you have noted any left to CI.

## 7. Open the PR

Open a `chore(deps)` PR with the [open-pr skill](../open-pr/SKILL.md). For the all-Dependabot-red case, once it has **merged**, comment `@dependabot rebase` on each open Dependabot PR.

Done when the Trivy check is green on the fix and on each rebased PR.
