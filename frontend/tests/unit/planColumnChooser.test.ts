/**
 * The Plan's column chooser state: what the dialog is seeded with, and what a commit saves, so the
 * todo list's field set (planChosenColIds) and the grid's visibility follow.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';
import ColumnPickerDialog from '#lib/components/ColumnPickerDialog.svelte';
import { createPlanColumnChooser } from '#lib/components/plan/planColumnChooser.svelte.js';
import { PLAN_COL_IDS, PLAN_COLUMNS, planChosenColIds, planVisibleColIds } from '#lib/utils/plan-grid-config.js';
import { defaultPlanLayout, loadPlanLayout, savePlanLayout } from '#lib/utils/planColumnLayouts.js';
import { commitFrom, startDraft } from '#lib/utils/columnChooserDraft.js';

const offered = PLAN_COLUMNS.filter((c) => c.picker === 'data').map((c) => c.colId);

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('createPlanColumnChooser', () => {
	it('dialogProps is computed once per layout change, not on every read', () => {
		const chooser = createPlanColumnChooser();
		const first = chooser.dialogProps;
		const getItem = vi.spyOn(localStorage, 'getItem');
		try {
			expect(chooser.dialogProps).toBe(first);
			expect(getItem).not.toHaveBeenCalled();
		} finally {
			getItem.mockRestore();
		}
		chooser.commit({ layout: { ...first.committed, comments: false }, charts: {} });
		expect(chooser.dialogProps).not.toBe(first);
		expect(chooser.dialogProps.committed.comments).toBe(false);
	});

	it('seeds the dialog with every offered column on and no saved layout', () => {
		const chooser = createPlanColumnChooser();
		const { committed, defaults, customLayout, groups } = chooser.dialogProps;
		expect(customLayout).toBe(false);
		expect(committed).toEqual(defaultPlanLayout());
		expect(defaults).toEqual(defaultPlanLayout());
		expect(groups).toEqual([{ legend: 'Columns', columns: PLAN_COLUMNS.filter((c) => c.picker === 'data') }]);
		expect(chooser.chosen).toEqual([...PLAN_COL_IDS]);
	});

	it('seeds the dialog with the saved layout over the defaults', () => {
		savePlanLayout({ comments: false });
		const chooser = createPlanColumnChooser();
		expect(chooser.dialogProps.customLayout).toBe(true);
		expect(chooser.dialogProps.committed.comments).toBe(false);
		expect(chooser.dialogProps.committed.priority).toBe(true);
		expect(Object.keys(chooser.dialogProps.committed).sort()).toEqual([...offered].sort());
	});

	it('a commit saves, bumps layoutVersion once and changes the chosen columns', () => {
		const chooser = createPlanColumnChooser();
		chooser.commit({ layout: { ...chooser.dialogProps.committed, comments: false }, charts: {} });
		expect(loadPlanLayout()?.comments).toBe(false);
		expect(chooser.layoutVersion).toBe(1);
		expect(chooser.customLayout).toBe(true);
		expect(chooser.chosen).not.toContain('comments');
		expect(chooser.chosen).toEqual(planChosenColIds(loadPlanLayout()));
	});

	it('keeps the committed layout for the query and grid when storage denies writes', () => {
		const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
			throw new Error('denied');
		});
		const chooser = createPlanColumnChooser();
		chooser.commit({ layout: { comments: false }, charts: {} });
		expect(setItem).toHaveBeenCalledOnce();
		expect(chooser.layout).toEqual({ comments: false });
		expect(chooser.chosen).not.toContain('comments');
		expect(createPlanColumnChooser().chosen).toContain('comments');
	});

	it('persists a false override for a column inherited from defaults', () => {
		savePlanLayout({ priority: false });
		const chooser = createPlanColumnChooser();
		expect(chooser.chosen).toContain('comments');
		chooser.commit({ layout: { comments: false }, charts: {} });
		expect(chooser.chosen).not.toContain('comments');
		expect(loadPlanLayout()).toEqual({ priority: false, comments: false });
	});

	it('a commit matching what is stored saves nothing and does not bump layoutVersion', () => {
		savePlanLayout({ ...defaultPlanLayout(), comments: false });
		const chooser = createPlanColumnChooser();
		chooser.commit({ layout: chooser.dialogProps.committed, charts: {} });
		expect(chooser.layoutVersion).toBe(0);
	});

	it('a close with no change commits nothing: no save, no bump', () => {
		const chooser = createPlanColumnChooser();
		const { committed, customLayout, onCommit } = chooser.dialogProps;
		const c = commitFrom(startDraft(committed, {}), committed, {}, customLayout);
		if (c) onCommit(c);
		expect(chooser.layoutVersion).toBe(0);
		expect(loadPlanLayout()).toBeNull();
	});

	it('Reset then close clears the saved layout', () => {
		savePlanLayout({ comments: false });
		const chooser = createPlanColumnChooser();
		const { committed, defaults, customLayout, onCommit } = chooser.dialogProps;
		const draft = { ...startDraft(committed, {}), layout: { ...defaults }, reset: true };
		const c = commitFrom(draft, committed, {}, customLayout);
		expect(c).not.toBeNull();
		onCommit(c!);
		expect(loadPlanLayout()).toBeNull();
		expect(chooser.layoutVersion).toBe(1);
		expect(chooser.customLayout).toBe(false);
		expect(chooser.chosen).toEqual([...PLAN_COL_IDS]);
	});

	it('a commit keeps saved entries the dialog did not offer', () => {
		savePlanLayout({ retired: true });
		const chooser = createPlanColumnChooser();
		chooser.commit({ layout: { ...chooser.dialogProps.committed, comments: false }, charts: {} });
		expect(loadPlanLayout()?.retired).toBe(true);
	});
});

describe('planVisibleColIds: the tier hides, the chooser chooses', () => {
	it('at lg, a column left out of the chosen set is hidden', () => {
		const chosen = planChosenColIds({ comments: false });
		expect(planVisibleColIds('lg', chosen)).not.toContain('comments');
		expect(planVisibleColIds('lg', chosen)).toContain('priority');
	});

	it('at xs, a chosen Comments stays hidden (the tier wins)', () => {
		expect(planVisibleColIds('xs', [...PLAN_COL_IDS])).not.toContain('comments');
	});

	it('Action and Item always show, even when every offered column is off', () => {
		const none = planChosenColIds(Object.fromEntries(offered.map((id) => [id, false])));
		for (const tier of ['xs', 'sm', 'md', 'lg'] as const) {
			expect(planVisibleColIds(tier, none)).toEqual(['action', 'content']);
		}
	});
});

describe('the Plan chooser dialog', () => {
	afterEach(async () => {
		cleanup();
		await new Promise((r) => setTimeout(r, 50));
	});

	it('lists no Action or Item checkbox, and a checkbox for every offered column', () => {
		const chooser = createPlanColumnChooser();
		render(ColumnPickerDialog, { props: { open: true, ...chooser.dialogProps } });
		expect(screen.queryByLabelText('Action')).toBeNull();
		expect(screen.queryByLabelText('Item')).toBeNull();
		for (const col of PLAN_COLUMNS.filter((c) => c.picker === 'data')) {
			expect(screen.getByLabelText(col.label)).toBeTruthy();
		}
		expect(screen.queryAllByRole('switch')).toHaveLength(0);
	});
});
