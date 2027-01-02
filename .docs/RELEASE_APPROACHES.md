# Release approaches

Named ways of getting work to users without exposing unfinished parts. Refer to them by name in intents, specs, plans and PR descriptions. How to split the work into PRs is a separate choice: [PR strategies](PR_WORKFLOW.md#pr-strategies).

| Approach | Use it when |
|---|---|
| **Direct release** (default) | The change is complete when it merges: fixes, small features, docs. Merging to `main` releases it. |
| **[Dark backend](#dark-backend-merge-gated-frontend)** (default for multi-PR features) | The backend can ship first and the frontend can wait on a branch |
| **[Environment flag](#environment-flag)** | Unfinished or optional work should be on `main` but off |
| **[Role-gated](#role-gated-release-planned)** | Only testers and admins should see it first. Arrives with Jeeves |

Perspectize has **no runtime or per-user feature flags**: an environment flag is on or off for everyone in that environment.

---

## Dark backend, merge-gated frontend

**Short name:** *dark backend*. **Status:** the default for multi-PR features.

The backend ships to production early but unused. The frontend reaches users only when its PR merges to `main`.

### How it works

1. **Backend slices are dark-launched.**
   - They merge to `main` and deploy to production while nothing calls them yet.
   - Each slice must be purely additive: a new table or column, optional new GraphQL arguments or fields, new queries or mutations.
   - Existing clients never send the new arguments, so users see no change.
   - Test through backend tests and the GraphQL endpoint.
2. **Frontend slices are merge-gated.**
   - They stay on the feature's long-running integration branch, with no flag.
   - Test them from local, demo or preview builds against the already-deployed backend.
   - They reach users only when merged to `main`.
3. **PRs split by stack**, typically migration → backend → frontend. Each PR links back to its intent.
4. **Migrations** still follow [Migration Rollout](MIGRATION_ROLLOUT.md): applied by hand per environment, never during development.

### Rules for a dark slice

- **Additive only.** No renamed or removed fields, and no changed defaults or behaviour for existing arguments.
- **Safe if called.** Auth and owner guards and the [query budget](QUERY_BUDGET.md) apply, as if the feature were live.
- **Nothing user-visible.** If a change shows up in the current UI, it isn't dark; it ships as a normal PR.

### Trade-offs

- **Pro:** no flag code to write or later remove, and the backend is exercised in production early.
- **Pro:** backend changes reach `main` early, so the long-running branch stays mostly frontend.
- **Con:** frontend PRs waiting on the integration branch drift from `main`. Rebase the branch on `origin/main` regularly.
- **Con:** you can't test the new UI in production with real data before release.

**First used by:** [calculated columns intent](../project-management/intents/calculated-columns.md).

---

## Environment flag

**Status:** available; use it when a dark backend doesn't fit, e.g. a feature that needs an API key or an owner's go-ahead before it is turned on.

- **Off by default.** Backend: an environment variable read in `internal/config` (e.g. `SOURCE_DATA_SWEEP_ENABLED`). Frontend: a `VITE_` variable, fixed at build time (e.g. `VITE_FEATURE_CONTRIBUTE_TAB`). List both in `.env.example`.
- **The backend enforces it.** A `VITE_` flag only hides UI; it protects nothing.
- **Turning it on** needs a redeploy (backend) or a rebuild (frontend).
- **Trade-off:** the work reaches `main` early and doesn't drift, but the flag is code to remove once the feature is on for good.

---

## Role-gated release (planned)

**Status:** arrives with Jeeves, its first user, which adds a `tester` role. Testers and admins see the feature; everyone else doesn't. An environment flag can still switch the whole feature off.

With it, unfinished UI can merge to `main` and stay hidden behind a role or permission check. The frontend hides it, and the resolvers enforce it. This replaces "merge-gated" for features that need production testing with real data, or that are only ever for certain users.

Also known as entitlement-based rollout, or permission-gated features.

---

## Feature flag service (not now)

**Decision (2027-01-02):** no Flagsmith or similar service yet. Roles decide who sees a feature and environment flags decide whether it runs, which covers a small user base with one environment. A service would add another dependency and another place to check when something is missing.

**Revisit when** one of these is a real need:

- switching a feature on or off without a redeploy, more than occasionally
- releasing to a percentage of users, or comparing two versions
- several features in test at once, each with a different group of people

This doesn't depend on adding more environments.
