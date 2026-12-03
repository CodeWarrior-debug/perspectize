/**
 * Cells for the plan columns on the Activity table: the viewer's open plan todos on a row, one chip
 * per todo. Finished todos (DONE, DROPPED) are left out, so a row shows only what is still to do.
 *
 * The todos come from the per-row plan cache (readPlanTodos). A row not yet filled, or a signed-out
 * viewer, shows nothing; a filled row with no open todo shows an em dash, as for any empty value. The
 * renderer builds DOM, so it is tested under jsdom; the rest is pure.
 */
import type { ListPlanTodo } from '#lib/queries/userTodos/myTodosByContent.js';
import { readPlanTodos } from '#lib/queries/userTodos/planTodoReader.js';
import { EMPTY_VALUE } from '#lib/utils/formatting.js';
import {
	planDateLabel,
	planListLabel,
	planPercentLabel,
	planPriorityLabel,
	planStatusLabel,
} from '#lib/utils/plan-grid-config.js';

/** The text one todo contributes to a plan column (EMPTY_VALUE when that todo has no value). */
export type PlanPick = (todo: ListPlanTodo) => string;

/** One pick per plan column, keyed by the column's short name. */
export const PLAN_PICKS = {
	action: (todo) => todo.action.label,
	priority: (todo) => planPriorityLabel(todo.priority),
	status: (todo) => planStatusLabel(todo.status),
	percent: (todo) => planPercentLabel(todo.percentComplete),
	due: (todo) => planDateLabel(todo.dueDate),
	list: (todo) => planListLabel(todo.list, todo.listPosition),
} satisfies Record<string, PlanPick>;

/** The todos a plan column shows: every todo except the finished ones. */
export function openPlanTodos(todos: readonly ListPlanTodo[]): ListPlanTodo[] {
	return todos.filter((todo) => todo.status !== 'DONE' && todo.status !== 'DROPPED');
}

/** One value per open todo, in the order the server returned them. Empty when none is open. */
export function planCellValues(todos: readonly ListPlanTodo[] | null | undefined, pick: PlanPick): string[] {
	if (!todos) return [];
	return openPlanTodos(todos).map(pick);
}

/** The export text of a plan cell: the values that are present, comma-separated; blank when none. */
export function planCellText(todos: readonly ListPlanTodo[] | null | undefined, pick: PlanPick): string {
	return planCellValues(todos, pick)
		.filter((value) => value !== EMPTY_VALUE)
		.join(', ');
}

/**
 * AG Grid cell renderer for a plan column: a chip per open todo, or a muted dash when the viewer
 * has none open. A row with no cache entry yet renders nothing (the fill refreshes it).
 */
export function planCellRenderer(pick: PlanPick) {
	return (params: { data?: { id?: string | number } }): HTMLElement | string => {
		const id = params.data?.id;
		const todos = id === undefined ? undefined : readPlanTodos(Number(id));
		if (!todos) return '';
		const box = document.createElement('div');
		box.className = 'flex h-full w-full items-center gap-1 overflow-hidden';
		const values = planCellValues(todos, pick);
		if (values.length === 0) {
			const dash = document.createElement('span');
			dash.className = 'text-muted-foreground';
			dash.textContent = EMPTY_VALUE;
			box.appendChild(dash);
			return box;
		}
		for (const value of values) {
			const chip = document.createElement('span');
			chip.className = 'inline-flex items-center rounded bg-muted px-1.5 py-0.5 text-xs whitespace-nowrap';
			chip.textContent = value;
			box.appendChild(chip);
		}
		return box;
	};
}
