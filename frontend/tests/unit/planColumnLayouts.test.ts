/**
 * Plan's single saved column layout (table and list mode share it) and the columns the Plan list
 * fetches for it. Each storage state is named: none, saved, cleared, corrupt and blocked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	PLAN_COLUMN_LAYOUT_KEY,
	clearPlanLayout,
	defaultPlanLayout,
	loadPlanLayout,
	savePlanLayout,
} from '#lib/utils/planColumnLayouts.js';
import { PLAN_COLUMNS, PLAN_COL_IDS, planChosenColIds } from '#lib/utils/plan-grid-config.js';

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

const DATA_COL_IDS = PLAN_COLUMNS.filter((c) => c.picker === 'data').map((c) => c.colId);

describe('PLAN_COLUMNS picker', () => {
	it('pins Action and Item; every other column is offered', () => {
		expect(PLAN_COLUMNS.filter((c) => c.picker === 'none').map((c) => c.colId)).toEqual(['action', 'content']);
		expect(DATA_COL_IDS).toEqual(PLAN_COL_IDS.filter((id) => id !== 'action' && id !== 'content'));
	});
});

describe('planColumnLayouts storage', () => {
	it('uses the perspectize:planColumns:v1 key', () => {
		expect(PLAN_COLUMN_LAYOUT_KEY).toBe('perspectize:planColumns:v1');
	});

	it('no saved layout loads null', () => {
		expect(loadPlanLayout()).toBeNull();
	});

	it('a saved layout loads back, and clearing it loads null again', () => {
		savePlanLayout({ priority: false, comments: true });
		expect(JSON.parse(localStorage.getItem(PLAN_COLUMN_LAYOUT_KEY)!)).toEqual({ priority: false, comments: true });
		expect(loadPlanLayout()).toEqual({ priority: false, comments: true });
		clearPlanLayout();
		expect(loadPlanLayout()).toBeNull();
		expect(localStorage.getItem(PLAN_COLUMN_LAYOUT_KEY)).toBeNull();
	});

	it('invalid JSON or a non-layout value loads null', () => {
		localStorage.setItem(PLAN_COLUMN_LAYOUT_KEY, '{not json');
		expect(loadPlanLayout()).toBeNull();
		localStorage.setItem(PLAN_COLUMN_LAYOUT_KEY, JSON.stringify({ priority: 'yes' }));
		expect(loadPlanLayout()).toBeNull();
		localStorage.setItem(PLAN_COLUMN_LAYOUT_KEY, JSON.stringify([true]));
		expect(loadPlanLayout()).toBeNull();
	});

	it('blocked storage loads null, and save and clear do not throw', () => {
		const getItem = vi.spyOn(localStorage, 'getItem').mockImplementation(() => {
			throw new Error('denied');
		});
		const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
			throw new Error('denied');
		});
		const removeItem = vi.spyOn(localStorage, 'removeItem').mockImplementation(() => {
			throw new Error('denied');
		});
		expect(loadPlanLayout()).toBeNull();
		expect(() => savePlanLayout({ priority: true })).not.toThrow();
		expect(() => clearPlanLayout()).not.toThrow();
		for (const spy of [getItem, setItem, removeItem]) expect(spy).toHaveBeenCalledOnce();
	});

	it('defaultPlanLayout turns every offered column on and names no pinned one', () => {
		expect(defaultPlanLayout()).toEqual(Object.fromEntries(DATA_COL_IDS.map((id) => [id, true])));
	});
});

describe('planChosenColIds', () => {
	it('with no saved layout, every column (the default)', () => {
		expect(planChosenColIds(null)).toEqual([...PLAN_COL_IDS]);
	});

	it('the default layout chooses every column too', () => {
		expect(planChosenColIds(defaultPlanLayout())).toEqual([...PLAN_COL_IDS]);
	});

	it('a saved layout gives its true entries plus the pinned Action and Item, in column order', () => {
		const layout = Object.fromEntries(DATA_COL_IDS.map((id) => [id, id === 'comments' || id === 'priority']));
		expect(planChosenColIds(layout)).toEqual(['action', 'content', 'priority', 'comments']);
	});

	it('a column the layout has no entry for keeps its default (on)', () => {
		const layout = Object.fromEntries(DATA_COL_IDS.filter((id) => id !== 'dueDate').map((id) => [id, false]));
		expect(planChosenColIds(layout)).toEqual(['action', 'content', 'dueDate']);
	});

	it('ignores unknown layout entries, and a false pinned entry keeps it', () => {
		const layout = { ...Object.fromEntries(DATA_COL_IDS.map((id) => [id, false])), nope: true, action: false };
		expect(planChosenColIds(layout)).toEqual(['action', 'content']);
	});
});
