/**
 * The plan columns on the Activity table: which todos a cell shows, the text it exports, and the
 * chips its renderer draws. States covered: signed-out (null), no todos, open todos, and only
 * finished todos (hidden, so the cell reads as empty).
 */
import { describe, it, expect } from 'vitest';
import type { ListPlanTodo } from '#lib/queries/userTodos/myTodosByContent.js';
import { setPlanTodoReader } from '#lib/queries/userTodos/planTodoReader.js';
import { EMPTY_VALUE } from '#lib/utils/formatting.js';
import {
	PLAN_PICKS,
	openPlanTodos,
	planCellRenderer,
	planCellText,
	planCellValues,
} from '#lib/utils/planColumnFormat.js';
import { planColumns } from '#lib/utils/libraryColumns/columnsPlan.js';

const todo = (overrides: Partial<ListPlanTodo> = {}): ListPlanTodo => ({
	id: '1',
	action: { label: 'Watch' },
	priority: 5000,
	status: 'NOT_STARTED',
	percentComplete: 0,
	dueDate: '2026-03-04',
	list: { id: 'L1', name: 'Weekend' },
	listPosition: 2,
	...overrides,
});

const open = todo({ id: '1', action: { label: 'Watch' } });
const inProgress = todo({ id: '2', action: { label: 'Share' }, status: 'IN_PROGRESS', percentComplete: 40 });
const done = todo({ id: '3', action: { label: 'Rate' }, status: 'DONE', percentComplete: 100 });
const dropped = todo({ id: '4', action: { label: 'Skip' }, status: 'DROPPED' });

describe('openPlanTodos', () => {
	it('keeps NOT_STARTED and IN_PROGRESS, and drops DONE and DROPPED', () => {
		expect(openPlanTodos([open, done, inProgress, dropped]).map((t) => t.id)).toEqual(['1', '2']);
	});
});

describe('planCellValues and planCellText', () => {
	it('signed out (null): no values and empty export text', () => {
		expect(planCellValues(null, PLAN_PICKS.action)).toEqual([]);
		expect(planCellText(null, PLAN_PICKS.action)).toBe('');
	});

	it('no todos on the row ([]): no values and empty export text', () => {
		expect(planCellValues([], PLAN_PICKS.action)).toEqual([]);
		expect(planCellText([], PLAN_PICKS.action)).toBe('');
	});

	it('open todos: one value per todo, in server order, comma-joined for export', () => {
		expect(planCellValues([open, inProgress], PLAN_PICKS.action)).toEqual(['Watch', 'Share']);
		expect(planCellText([open, inProgress], PLAN_PICKS.action)).toBe('Watch, Share');
	});

	it('only finished todos: hidden, so no values and empty export text', () => {
		expect(planCellValues([done, dropped], PLAN_PICKS.action)).toEqual([]);
		expect(planCellText([done, dropped], PLAN_PICKS.action)).toBe('');
	});

	it('formats each column from the todo fields', () => {
		expect(PLAN_PICKS.percent(inProgress)).toBe('40%');
		expect(PLAN_PICKS.status(inProgress)).toBe('In progress');
		expect(PLAN_PICKS.due(open)).toBe('Mar 4, 2026');
		expect(PLAN_PICKS.list(open)).toBe('Weekend · 2');
	});

	it('a missing value is an em dash per todo, and is left out of the export text', () => {
		const noList = todo({ list: null, listPosition: null, dueDate: null, priority: null });
		expect(PLAN_PICKS.list(noList)).toBe(EMPTY_VALUE);
		expect(PLAN_PICKS.due(noList)).toBe(EMPTY_VALUE);
		expect(PLAN_PICKS.priority(noList)).toBe(EMPTY_VALUE);
		expect(planCellText([noList, open], PLAN_PICKS.list)).toBe('Weekend · 2');
	});
});

describe('planCellRenderer', () => {
	// The cell reads its row's todos from the plan cache (readPlanTodos), keyed by the row id.
	const render = (todos: ListPlanTodo[] | undefined) => {
		setPlanTodoReader(todos === undefined ? null : () => todos);
		return planCellRenderer(PLAN_PICKS.action)({ data: { id: '9' } });
	};

	it('signed out, or the row not filled yet (undefined): renders nothing', () => {
		expect(render(undefined)).toBe('');
		setPlanTodoReader(null);
	});

	it('no todos on the row: renders a muted em dash and no chip', () => {
		const el = render([]) as HTMLElement;
		expect(el.textContent).toBe(EMPTY_VALUE);
		expect(el.querySelector('span')?.className).toContain('text-muted-foreground');
		expect(el.querySelector('span.rounded')).toBeNull();
	});

	it('open todos: one chip per open todo', () => {
		const el = render([open, inProgress]) as HTMLElement;
		const chips = [...el.querySelectorAll('span.rounded')].map((s) => s.textContent);
		expect(chips).toEqual(['Watch', 'Share']);
	});

	it('only finished todos: shows the em dash, not the finished todo', () => {
		const el = render([done]) as HTMLElement;
		expect(el.textContent).toBe(EMPTY_VALUE);
		expect(el.querySelector('span.rounded')).toBeNull();
	});
});

describe('plan column definitions', () => {
	it('are picker-only, unsortable and unfilterable, with an export text each', () => {
		expect(planColumns.map((c) => c.colId)).toEqual([
			'planAction',
			'planPriority',
			'planStatus',
			'planPercent',
			'planDue',
			'planList',
		]);
		for (const col of planColumns) {
			expect(col.picker).toBe('data');
			expect(col.sort).toBe(false);
			expect(col.grid.filter).toBe(false);
			expect(col.views).toBeUndefined();
			expect(col.exportText).toBeTypeOf('function');
		}
	});
});
