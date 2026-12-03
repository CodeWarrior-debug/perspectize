/**
 * The plan columns: the viewer's own open plan todos on each Activity row (see planColumnFormat.ts).
 * Picker-only: each is hidden in every default set, so it shows only when the user turns it on.
 * Display only. There is no sort or filter yet, so each column is unsortable and unfilterable.
 */
import type { LibraryColumn } from './definition';
import { PLAN_PICKS, planCellRenderer, planCellText, type PlanPick } from '#lib/utils/planColumnFormat.js';
import { readPlanTodos } from '#lib/queries/userTodos/planTodoReader.js';

function planColumn(colId: string, label: string, width: number, headerTooltip: string, pick: PlanPick): LibraryColumn {
	return {
		colId,
		label,
		picker: 'data',
		sort: false,
		exportText: (row) => planCellText(readPlanTodos(Number(row.id)), pick),
		grid: {
			headerTooltip,
			width,
			sortable: false,
			filter: false,
			cellRenderer: planCellRenderer(pick),
		},
	};
}

/** The six plan columns, in picker order. */
export const planColumns: readonly LibraryColumn[] = [
	planColumn('planAction', 'Plan action', 160, 'Your open plan actions for this item', PLAN_PICKS.action),
	planColumn(
		'planPriority',
		'Plan priority',
		110,
		'Priority of your open plan actions for this item',
		PLAN_PICKS.priority,
	),
	planColumn('planStatus', 'Plan status', 130, 'Status of your open plan actions for this item', PLAN_PICKS.status),
	planColumn(
		'planPercent',
		'Plan % complete',
		130,
		'Progress of your open plan actions for this item',
		PLAN_PICKS.percent,
	),
	planColumn('planDue', 'Plan due date', 130, 'Due date of your open plan actions for this item', PLAN_PICKS.due),
	planColumn(
		'planList',
		'Plan list',
		170,
		'List and sequence of your open plan actions for this item',
		PLAN_PICKS.list,
	),
];

/** Column ids of the plan columns. */
export const PLAN_COLUMN_IDS: readonly string[] = planColumns.map((c) => c.colId);

/**
 * Whether a saved column setup shows any plan column, which decides if the Activity list asks the
 * server for the viewer's todos. A layout that does not name a plan column (or no saved layout, which
 * means the defaults, where none is shown) asks for nothing. The mobile card list has no plan column.
 */
export function planColumnsOn(
	layout: Readonly<Record<string, boolean>> | null | undefined,
	cardMode: boolean,
): boolean {
	if (cardMode || !layout) return false;
	return PLAN_COLUMN_IDS.some((colId) => layout[colId] === true);
}
