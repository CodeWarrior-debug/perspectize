/**
 * The plan columns' effect on the Activity list request. The viewer's todos are selected only when a
 * plan column is shown, so the key must change with that flag (the queryFn sends it) and the default
 * request (the anonymous route prefetch) must stay byte-for-byte the same. Also pins the defaults:
 * no plan column is shown in any default set, and a saved layout decides it.
 */
import { describe, it, expect } from 'vitest';
import { hashKey } from '@tanstack/svelte-query';
import { LIST_CONTENT, libraryListRequest } from '#lib/queries/content/index.js';
import { parseGridParams } from '#lib/utils/gridUrlState.js';
import { defaultColumnVisibility } from '#lib/utils/libraryColumns/index.js';
import { PLAN_COLUMN_IDS, planColumnsOn } from '#lib/utils/libraryColumns/columnsPlan.js';

const params = (qs: string) => parseGridParams(new URLSearchParams(qs));

describe('libraryListRequest with the plan columns', () => {
	it('without withPlan, the key and variables match the default request', () => {
		const implicit = libraryListRequest(params(''), null);
		const explicit = libraryListRequest(params(''), null, false);
		expect(hashKey(explicit.queryKey)).toBe(hashKey(implicit.queryKey));
		expect(explicit.variables).toEqual(implicit.variables);
		expect(implicit.variables.withPlan).toBeUndefined();
	});

	it('withPlan changes the key, so a toggled column never reads the other list', () => {
		const off = libraryListRequest(params(''), null, false);
		const on = libraryListRequest(params(''), null, true);
		expect(hashKey(on.queryKey)).not.toBe(hashKey(off.queryKey));
		expect(on.variables).toMatchObject({ withPlan: true });
	});

	it('withPlan is sent in the variables the key was built from (every key variable is sent)', () => {
		const req = libraryListRequest(params('mode=all'), null, true);
		expect(req.variables.withPlan).toBe(true);
		expect(hashKey(req.queryKey)).toBe(hashKey(libraryListRequest(params('mode=all'), null, true).queryKey));
	});

	it('the query selects myTodos only behind the withPlan variable, defaulting to off', () => {
		expect(LIST_CONTENT).toContain('$withPlan: Boolean = false');
		expect(LIST_CONTENT).toContain('myTodos @include(if: $withPlan)');
	});
});

describe('planColumnsOn', () => {
	it('no saved layout (the defaults): no plan column, so no todos are asked for', () => {
		expect(planColumnsOn(null, false)).toBe(false);
	});

	it('a saved layout with every plan column off: nothing asked for', () => {
		const layout = Object.fromEntries(PLAN_COLUMN_IDS.map((id) => [id, false]));
		expect(planColumnsOn({ ...layout, item: true }, false)).toBe(false);
	});

	it('a saved layout that shows one plan column: asked for', () => {
		expect(planColumnsOn({ planDue: true }, false)).toBe(true);
	});

	it('the mobile card list (cardMode): never asked for, even with a plan column saved', () => {
		expect(planColumnsOn({ planAction: true }, true)).toBe(false);
	});
});

describe('plan columns are hidden in every default set', () => {
	it.each(['xs', 'sm', 'md', 'lg'] as const)('at tier %s, no default view shows a plan column', (tier) => {
		for (const view of ['general', 'movie', 'book', 'webpage', 'claim'] as const) {
			const { visible, hidden } = defaultColumnVisibility(tier, view);
			for (const colId of PLAN_COLUMN_IDS) {
				expect(visible).not.toContain(colId);
				expect(hidden).toContain(colId);
			}
		}
	});
});
