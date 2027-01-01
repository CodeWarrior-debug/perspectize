# Frontend Dependency Upgrade Analysis

**Generated:** 2027-01-01 · **Last applied:** 2027-01-01
**Scope:** `frontend/package.json` (SvelteKit app)
**Tool used:** [`npm-check-updates`](https://github.com/raine/npm-check-updates) (`npx npm-check-updates`), cross-referenced with npm registry publish timestamps for "how far behind" figures.

This report lives alongside the monthly maintenance routine (see [SKILL.md](SKILL.md)) — re-run `npx npm-check-updates` each month and refresh this table rather than treating it as a one-off.

Only packages where `ncu` reports a newer version are listed. Everything else in `package.json` is already on the latest published version as of this report.

## Applied this run (2027-01 routine)

`ncu --target minor`: `@tanstack/svelte-query` 6.4.15, `bits-ui` 2.24.5, `tailwind-variants` 4.2.2, `@lucide/svelte` 1.98.0, `@stryker-mutator/*` 10.3.0, `@typescript-eslint/parser` 8.79.0, `graphql` 16.16.0, `jscpd` 5.5.0, `knip` 6.59.0, `svelte` 5.64.0. The `prosemirror-transform: 1.12.0` exact pin stays: without it 1.14.0 resolves, a second `prosemirror-model` loads and the Quote button test in `CommentsEditor.test.ts` fails. `pnpm run check` 0 errors; unit tests 5130 passed, 15 skipped.

Held: `@typescript/native` stays on `~7.0.2`. With 7.1.2, `svelte-check` fails until the tsconfig declares `contentMappers` and `@sveltejs/ts-content-mapper` is installed; that is its own PR.

`pnpm audit` still reports `tar` 7.5.24 (patched only in 8.x; reached through `@grafana/faro-rollup-plugin`, dev only), and `minimatch` (11.0.5 via `@typescript-eslint`, fixed in 11.0.7), `terser` and `@isaacs/nonrecursive-glob-match` findings.

## Major updates (need review)

| Package | Current | Latest | Notes |
|---|---|---|---|
| `graphql` | ^16.16.0 | ^17.2.0 | Check the `graphql-request` and `graphql-ws` peer ranges first |
| `typescript` | ^6.0.3 | ^7.1.2 | **Blocked:** `@typescript-eslint/parser` 8.79.0 declares `<6.1.0` (`svelte-check` 4.8.2 now accepts `^7.1.0`) |
