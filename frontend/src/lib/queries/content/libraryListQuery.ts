/**
 * The Library list query, built from the columns the list needs: the saved column layout for the
 * view (or the view's default columns), plus every column in the sort list and every column with a
 * URL filter, since "Loaded" mode sorts and filters those client-side.
 *
 * The default columns are taken at the widest tier (`lg`): a column the current width hides still
 * shows at a wider one, and a resize must never fetch. Admin status is not consulted either, so the
 * route prefetch (which runs before the viewer is known) computes the same field set as the page.
 *
 * Pure apart from reading the saved layout from localStorage (savedLayoutFor).
 */
import { buildTableQuery, type BuiltTableQuery, type TableQueryShape } from '#lib/queries/fieldSelection/index.js';
import { loadLayout, type ColumnLayout } from '#lib/utils/columnLayouts.js';
import { columnViewFor, soloTypeFilter } from '#lib/utils/grid-config.js';
import type { GridParams } from '#lib/utils/gridUrlState.js';
import {
	COL_TO_FILTER_KEY,
	LIBRARY_COLUMNS,
	defaultColumnVisibility,
	libraryColumn,
} from '#lib/utils/libraryColumns/index.js';
import { LIBRARY_BASE } from '#lib/utils/libraryColumns/base.js';

/** The ListContent operation around the row fragments: variables, root call and paging. */
export const LIBRARY_LIST_SHAPE: TableQueryShape = {
	operationName: 'ListContent',
	variableDefs:
		'($first: Int, $after: String, $sortBy: ContentSortBy = UPDATED_AT, $sortOrder: SortOrder = DESC, $sorts: [ContentSortInput!], $filter: ContentFilter, $includeTotalCount: Boolean = true)',
	rootCall:
		'content(first: $first, after: $after, sortBy: $sortBy, sortOrder: $sortOrder, sorts: $sorts, filter: $filter, includeTotalCount: $includeTotalCount)',
	pageSelection: 'pageInfo { hasNextPage hasPreviousPage startCursor endCursor } totalCount',
	base: LIBRARY_BASE,
};

/** URL filter key → colId. */
const FILTER_KEY_TO_COL: ReadonlyMap<string, string> = new Map(
	Object.entries(COL_TO_FILTER_KEY).map(([colId, key]) => [key, colId]),
);

/** The always-visible columns the picker never offers (Perspectize, Item). */
const PINNED_COL_IDS: readonly string[] = LIBRARY_COLUMNS.filter((c) => c.picker === 'none').map((c) => c.colId);

/**
 * The colIds whose data the list fetches, in column order: the layout's visible columns (unknown
 * and retired colIds dropped), the view's default columns the layout has no entry for, and the
 * pinned columns; or the view's default columns when there is no saved layout. Plus every sorted
 * column and every URL-filtered column.
 */
export function libraryChosenColIds(params: GridParams, layout: ColumnLayout | null): string[] {
	const type = params.filters.type;
	const defaults = defaultColumnVisibility('lg', columnViewFor(type), soloTypeFilter(type)).visible;
	// A saved layout names only the columns that existed when it was saved. A column it has no entry
	// for keeps the view's default (the grid leaves it as is), so its fields are fetched when it shows.
	const visible = layout
		? [
				...Object.entries(layout)
					.filter(([, shown]) => shown)
					.map(([colId]) => colId),
				...defaults.filter((colId) => !(colId in layout)),
				...PINNED_COL_IDS,
			]
		: defaults;
	const sorted = params.sorts.map((s) => s.col);
	const filtered = Object.keys(params.filters).flatMap((key) => {
		const colId = FILTER_KEY_TO_COL.get(key);
		return colId ? [colId] : [];
	});
	const chosen = new Set([...visible, ...sorted, ...filtered]);
	return LIBRARY_COLUMNS.filter((c) => chosen.has(c.colId)).map((c) => c.colId);
}

/** The list query for these params and layout (memoised per field set by buildTableQuery). */
export function libraryListQuery(params: GridParams, layout: ColumnLayout | null): BuiltTableQuery {
	const fragments = libraryChosenColIds(params, layout).flatMap((colId) => {
		const data = libraryColumn(colId)?.data;
		return data ? [data] : [];
	});
	return buildTableQuery(LIBRARY_LIST_SHAPE, fragments);
}

/** The saved column layout for the params' view, or null when there is none or storage fails. */
export function savedLayoutFor(params: GridParams): ColumnLayout | null {
	try {
		return loadLayout(columnViewFor(params.filters.type));
	} catch {
		return null;
	}
}
