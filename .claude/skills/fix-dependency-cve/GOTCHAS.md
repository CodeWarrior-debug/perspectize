# Dependency scanning: setup and gotchas

Reference for the [fix-dependency-cve skill](SKILL.md), which holds the remediation steps.

> Scope: dependency CVE scanning (Trivy + `pnpm audit` + `govulncheck`).
> For secret management, auth layers, and rotation, see [SECURITY.md](../../../.docs/SECURITY.md).

## The scanner setup

| Scanner | Scope | Where it runs |
|---------|-------|---------------|
| **Trivy** ([trivy.yml](../../../.github/workflows/trivy.yml)) | The whole repo (`scan-ref: .`): `backend/go.mod` and `frontend/pnpm-lock.yaml` (`extension/` has only dev deps). Dev deps suppressed | CI gate on PRs and pushes to `main` |
| **`pnpm audit --prod`** | Frontend production dependency tree | Local, before pushing lockfile changes |
| **`govulncheck`** | Go modules, **call-graph aware** (only reports vulns you actually reach) | Local, optional deeper check: `go -C backend run golang.org/x/vuln/cmd/govulncheck@latest ./...` |
| **Dependabot** ([dependabot.yml](../../../.github/dependabot.yml)) | Opens PRs for outdated/vulnerable deps (`gomod` in `backend/`, `npm` in `frontend/`, `github-actions`, `docker`) | Automated |

The Trivy workflow is the **CI gate**. It triggers only when
`frontend/pnpm-lock.yaml`, `backend/go.sum`, or the workflow file itself
changes, and fails the build on `HIGH,CRITICAL` findings that have a released
fix (`ignore-unfixed: true`). If `extension/` gains a production dependency,
scan its lockfile too and add it to the workflow's `paths:`.

To install Trivy locally, use the version in the workflow's `version:` input, so
local results match CI:

```bash
curl -sfL https://raw.githubusercontent.com/aquasecurity/trivy/main/contrib/install.sh -o /tmp/trivy-install.sh
sh /tmp/trivy-install.sh -b /tmp/trivy-bin <version>
```

## Gotchas (learned the hard way)

### 1. `trivy-action` + `format: sarif` ignores the severity filter for exit-code

The `aquasecurity/trivy-action` builds the SARIF report **"with all
severities"** regardless of the `severity:` input, and then evaluates
`exit-code` against that full set. Result: a leftover LOW/MEDIUM transitive
finding fails the build even when there are **zero** HIGH/CRITICAL.

**Fix:** gate on a `table`-format step (which *does* respect `severity:`), and
make the SARIF step upload-only (`exit-code: 0`,
`limit-severities-for-sarif: true`, `if: always()`).
[trivy.yml](../../../.github/workflows/trivy.yml) does both; keep that split.

### 2. `format: sarif` hides findings from the GHA log

SARIF output goes to a file (uploaded to the Security tab), so a failing run
shows only `Process completed with exit code 1` with no detail. Always have the
**gating** step use `format: table` so findings are visible inline in the run
log. Don't debug Trivy failures from the log alone — reproduce locally
([skill step 3](SKILL.md#3-reproduce-locally)).

### 3. `pnpm audit` ≠ what Trivy sees — use `--prod`

Trivy scans the **production** dependency tree, including transitive deps pulled
in through peer dependencies. Plain `pnpm audit` (all deps) can both over-report
(dev-only noise) and miss the framing CI cares about. Use `pnpm audit --prod`.

Real example: `svelte-clerk` peer-depends on `@sveltejs/kit`, which dragged in
vulnerable `vite`, `devalue`, and `cookie`. None were direct production dependencies —
they only surfaced under `--prod`, the same view Trivy uses.

### 4. Different scanners use different databases

`pnpm audit` uses the npm advisory DB; Trivy uses its own (which includes Go
advisories npm never sees). A clean `pnpm audit` does **not** mean Trivy is
clean. Example: `go-jose/v3` CVE-2026-34986 (HIGH) was flagged by Trivy's Go DB
and invisible to npm tooling. Run the scanner that gates CI, not a proxy.

### 5. Prefer `^` over `>=` in pnpm `overrides`

**Overrides live in `frontend/pnpm-workspace.yaml`'s `overrides:` block only
— never in `package.json`'s `pnpm.overrides`.** With `package.json#pnpm.overrides`
non-empty, pnpm's config loader replaces the whole `overrides` object instead
of merging it with `pnpm-workspace.yaml`'s, so the workspace file's entries
are silently ignored (no warning, no error) — a known, currently-open
upstream pnpm bug ([#10675](https://github.com/pnpm/pnpm/issues/10675),
[#10614](https://github.com/pnpm/pnpm/issues/10614), open as of pnpm
10.29.3). Worse, `pnpm/action-setup` in CI and Dependabot's pnpm helper
resolve the two files in opposite priority order, so if both are populated
and drift apart, Dependabot PRs regenerate the lockfile against the wrong
file's values and fail `pnpm install --frozen-lockfile` in CI with
`ERR_PNPM_LOCKFILE_CONFIG_MISMATCH`. Keep `package.json#pnpm.overrides` empty
and put every override in `pnpm-workspace.yaml` (see the comment there). This
should be revisited once the repo bumps pnpm past whatever version fixes the
upstream bug — and again at pnpm 11, which drops `package.json#pnpm` support
entirely in favor of `pnpm-workspace.yaml`, potentially reversing which file
"wins" in the interim.

`>=x` lets a transitive resolve to a future **major** version with breaking
changes. `^x` pins to the current major while still taking the security patch.

```yaml
# frontend/pnpm-workspace.yaml
overrides:
  cookie: ^0.7.2          # good: patched, but won't jump to 1.x
  picomatch: ^4.0.4
  # avoid: cookie: ">=0.7.2"
```

When overriding a package only on a specific path, scope it:
`'vitest>picomatch': ^4.0.5`. (An override version must actually exist: check
with `npm view <pkg> versions --json`.)

**Exception — pin exact when a specific version must be excluded.** Caret only
bounds the *major* (or, below `1.0.0`, the *minor*) — it doesn't exclude a
single bad version within that range. If the override exists to keep a
*specific* published version out (blocked by `minimumReleaseAge`, see #7
below; or a known regression), use an exact pin instead:

```yaml
prosemirror-transform: 1.12.0   # exact: 1.12.1 satisfies ^1.12.0 too,
                                 # so caret wouldn't exclude it
```

An exact pin keeps winning over every later Dependabot bump of that package, so
remove it once the reason ends (the bad version is superseded, or the release
window has passed). A pin added only to get past `minimumReleaseAge` (#7) is the
usual offender: a past `@lucide/svelte` pin on `1.43.0` silently cancelled every
later bump. The `monthly-maintenance` dependency step lists the exact
pins to review.

**Exception — compound OR ranges for a skipped vulnerable band.** `nanoid`'s
override (`>=3.3.18 <5 || >=5.1.6 <6`) intentionally spans two major versions
to support both v3 and v5 consumers while excluding an all-vulnerable v4 —
don't collapse this to a single caret (`^5.1.6` would drop the v3 band
entirely and could break dependents pinned to it; see `de712a4` for the CI
compat break from over-narrowing this once already).

### 6. A path-filtered workflow won't re-run on workflow-only edits

If a workflow has a `paths:` filter, editing **only** the workflow file does not
re-trigger it — and a path-skipped run leaves the PR showing the stale previous
status. Add the workflow file to its own `paths:` so config changes re-validate:

```yaml
on:
  pull_request:
    paths:
      - "frontend/pnpm-lock.yaml"
      - "backend/go.sum"
      - ".github/workflows/trivy.yml"   # re-run when the scan config changes
```

### 7. pnpm's `minimumReleaseAge` blocks freshly-published transitive deps

pnpm's `minimumReleaseAge` (in **minutes**) refuses package versions published
within a rolling age window, as a supply-chain guard against just-published
(potentially compromised) packages. This isn't a CVE — it's a **timing**
check — and it fires on transitive deps you never touched directly.

**Where it's enforced:** Sevalla's frontend build enforces a 24h window. pnpm
10 (local + CI) has **no** window by default, so `frontend/pnpm-workspace.yaml`
sets `minimumReleaseAge: 1440` (24h) to match. Before that line existed, a
`pnpm install` that re-resolved the lockfile (e.g. after a `--theirs` merge
resolution) could pick a release hours old, pass CI, and then fail only the
Sevalla deploy (PR #463: `@opentelemetry/*@2.12.0`). On pnpm 10 the setting
applies when pnpm **resolves** versions (`install` after a lockfile change,
`add`, `update`); `install --frozen-lockfile` does not re-check entries already
in the lockfile, so CI can't catch a too-new entry that's already committed.
Check suspects with `npm view <pkg> time --json`. Dependabot's pnpm helper also
reads `pnpm-workspace.yaml`, so a Dependabot bump to a release under 24h old
may fail to resolve; it succeeds on the next run once the release has aged.

The failure looks like:

```
✗ Lockfile failed supply-chain policy check
[ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION] prosemirror-transform@1.12.1 was
published within the minimumReleaseAge cutoff
```

`prosemirror-transform@1.12.1` came in transitively via `@tiptap/*` (no
direct pin) and got resolved to the newest release, which happened to be
hours old. Same failure mode as `8939867`, which held `@sveltejs/kit` back for
this exact reason.

**Fix:** first try re-resolving: restore the lockfile from `origin/main` and
run `pnpm install` in `frontend/` (the workspace setting keeps new resolutions
out of the window). That's how #463 was fixed. If a range still forces the
too-new version, add an exact-pin override (see the exception under #5) to the last
version that's already past the age window — check publish dates with
`npm view <pkg> time --json`. Don't disable or loosen the policy itself; it's
doing its job. The pin can usually be relaxed (or removed) once a newer,
now-aged release exists and there's a reason to move off the pinned version.

### 8. A repo-root Trivy scan also walks `.claude/worktrees/`

`trivy fs .` from the repo root walks every checked-out worktree under `.claude/worktrees/` (gitignored, so CI never sees them). Those copies are often stale and report HIGH/CRITICAL findings that CI doesn't gate on. Checked 2026-10-23: the root scan reported findings for dozens of worktree copies, while the real `backend/go.mod` was clean.

Scan the lockfiles directly instead, as [skill step 3](SKILL.md#3-reproduce-locally) does.

Also compare against `origin/main`, not your checkout. The root checkout can be on an older branch whose lockfile differs from `main` by hundreds of lines, and a finding there may already be fixed on `main`.

### 9. Every Dependabot PR red on "Trivy vulnerability scan" = a CVE already on `main`

The Trivy workflow is path-filtered to lockfile changes, so a CVE published after the last dependency PR stays invisible until Dependabot's next batch, then fails all of them at once even though every other check is green. Don't fix the PRs one by one: fix `main` once ([skill step 1](SKILL.md#1-work-out-which-case-this-is)). Example: `golang.org/x/net` v0.61.0 → v0.62.0 (CVE-2026-78661, 2026-11).

Reading the failure through the GitHub MCP: `get_job_logs` with `return_content: true` needs `tail_lines` of about 400. A small tail returns only post-job cleanup. Look for the `Total: N (HIGH: …)` table in the first Trivy step (the `format: table` gate).

## Known unfixable findings

Some advisories have no patched release yet. Document them here rather than
suppressing silently, and re-check when upstream ships a fix. They do not fail
the gating step (`ignore-unfixed: true`), but the SARIF step lacks that flag, so
they can still show in the GitHub Security tab.

None recorded.
