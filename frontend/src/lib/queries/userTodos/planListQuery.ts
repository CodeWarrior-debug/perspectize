/**
 * The Plan todo list query, built from the columns the list needs: the saved Plan column layout,
 * or every column when there is none. The responsive tier is not consulted (a column the current
 * width hides still shows at a wider one, and a resize must never fetch).
 *
 * Pure: the caller passes the layout (loadPlanLayout).
 */
import {
	buildTableQuery,
	columnFragment,
	type BuiltTableQuery,
	type TableQueryShape,
} from '#lib/queries/fieldSelection/index.js';
import type { ColumnLayout } from '#lib/utils/columnLayouts.js';
import { PLAN_COLUMNS, planChosenColIds } from '#lib/utils/plan-grid-config.js';

/**
 * The fields every Plan row is fetched with, whatever columns are on screen: what the pinned Action
 * and Item columns, the Type and Perspective columns, drag-reorder (`listPosition`) and the phone
 * card list read. The card list sits in the base because card mode switches at a width breakpoint,
 * and a resize must never fetch.
 */
export const PLAN_BASE = columnFragment(`
	fragment PlanBase on UserTodo {
		id
		name
		listPosition
		status
		percentComplete
		list {
			id
			name
		}
		content {
			id
			name
			url
			contentType
			displayTitle
			verseStartID
			verseEndID
			movie
			book
		}
		action {
			id
			key
			label
			description
			typicalSequence
			isPreset
		}
	}
`);

/** The UserTodos operation around the row fragments: variables, root call and paging. */
export const PLAN_LIST_SHAPE: TableQueryShape = {
	operationName: 'UserTodos',
	variableDefs:
		'($first: Int, $after: String, $last: Int, $before: String, $sortBy: UserTodoSortBy, $sortOrder: SortOrder, $includeTotalCount: Boolean, $filter: UserTodoFilter)',
	rootCall:
		'userTodos(first: $first, after: $after, last: $last, before: $before, sortBy: $sortBy, sortOrder: $sortOrder, includeTotalCount: $includeTotalCount, filter: $filter)',
	pageSelection: 'pageInfo { hasNextPage hasPreviousPage startCursor endCursor } totalCount',
	base: PLAN_BASE,
};

/** The Plan list query for this layout (memoised per field set by buildTableQuery). */
export function planListQuery(layout: ColumnLayout | null): BuiltTableQuery {
	const chosen = new Set<string>(planChosenColIds(layout));
	const fragments = PLAN_COLUMNS.flatMap((c) => (chosen.has(c.colId) && c.data ? [c.data] : []));
	return buildTableQuery(PLAN_LIST_SHAPE, fragments);
}
