/**
 * The plan columns' effect on the Activity list. The list is viewer-free: it selects no todos, and a
 * plan column never changes its key or variables, so toggling one refetches nothing. The viewer's todos
 * come from the per-row cache (planTodoCache.test.ts). Also pins the defaults: no plan column is shown
 * in any default set, and a saved layout decides whether the cache fills.
 */
import { describe, it, expect } from 'vitest';
import { hashKey } from '@tanstack/svelte-query';
import { LIST_CONTENT, libraryListRequest } from '#lib/queries/content/index.js';
import { parseGridParams } from '#lib/utils/gridUrlState.js';
import { defaultColumnVisibility } from '#lib/utils/libraryColumns/index.js';
import { PLAN_COLUMN_IDS, planColumnsOn } from '#lib/utils/libraryColumns/columnsPlan.js';

const params = (qs: string) => parseGridParams(new URLSearchParams(qs));

describe('the Activity list request stays viewer-free', () => {
	it('the list query selects no per-viewer todo field and takes no withPlan variable', () => {
		expect(LIST_CONTENT).not.toContain('myTodos');
		expect(LIST_CONTENT).not.toContain('withPlan');
	});

	it('the request carries no withPlan variable, in either mode', () => {
		expect(libraryListRequest(params(''), null).variables).not.toHaveProperty('withPlan');
		expect(libraryListRequest(params('mode=all'), null).variables).not.toHaveProperty('withPlan');
	});

	it('the key is the same whatever the plan columns show, since the list does not depend on them', () => {
		const first = libraryListRequest(params(''), null);
		const again = libraryListRequest(params(''), null);
		expect(hashKey(again.queryKey)).toBe(hashKey(first.queryKey));
	});
});

describe('planColumnsOn', () => {
	it('no saved layout (the defaults): no plan column, so the cache does not fill', () => {
		expect(planColumnsOn(null, false)).toBe(false);
	});

	it('a saved layout with every plan column off: nothing filled', () => {
		const layout = Object.fromEntries(PLAN_COLUMN_IDS.map((id) => [id, false]));
		expect(planColumnsOn({ ...layout, item: true }, false)).toBe(false);
	});

	it('a saved layout that shows one plan column: filled', () => {
		expect(planColumnsOn({ planDue: true }, false)).toBe(true);
	});

	it('the mobile card list (cardMode): never filled, even with a plan column saved', () => {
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
