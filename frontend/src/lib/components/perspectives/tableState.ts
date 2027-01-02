/** What the footer's mode, sort and page size mean for the server request and the grid. */
import type { ColDef } from '@ag-grid-community/core';
import { headerMinWidth } from '#lib/utils/grid-header-width.js';
import { LOADED_MODE_FIRST } from '#lib/queries/content/libraryList.js';
import type { PerspectivesPageArgs } from '#lib/queries/metrics/index.js';
import type { SortSpec } from '#lib/utils/gridUrlState.js';
import {
	DEFAULT_METRIC_COLUMNS,
	displayToStorageBound,
	isNonFeelingMetric,
	type PerspectiveMetric,
	type PerspectiveScope,
} from '#lib/utils/perspectivesMetrics/registry.js';
import { breakoutTypes, rowValueRanges, type PerspectivesUrlState } from '#lib/utils/perspectivesMetrics/urlState.js';

/** The breakout's metric columns: the defaults plus any optional ones picked. */
export function breakoutMetrics(cols: readonly PerspectiveMetric[]): PerspectiveMetric[] {
	return [...new Set([...DEFAULT_METRIC_COLUMNS, ...cols])];
}

export function buildPerspectivesArgs(
	state: PerspectivesUrlState,
	scope: PerspectiveScope,
	cursor: { after: string | null },
): PerspectivesPageArgs {
	const loaded = state.mode === 'loaded';
	const shown = breakoutMetrics(state.cols).filter((m) => !state.hide.includes(m));
	const ranges = rowValueRanges(state).filter((r) => !loaded || !shown.includes(r.metric));
	const metricSort = !loaded && isNonFeelingMetric(state.pSort) ? (state.pSort as PerspectiveMetric) : null;
	const plain = !loaded && (state.pSort === 'UPDATED_AT' || state.pSort === 'CREATED_AT') ? state.pSort : null;
	return {
		first: loaded ? LOADED_MODE_FIRST : state.size,
		after: loaded ? undefined : (cursor.after ?? undefined),
		sortBy: plain ?? 'UPDATED_AT',
		sortOrder: plain ? state.pDir : 'DESC',
		metricSort: metricSort ? { metric: { metric: metricSort }, order: state.pDir } : undefined,
		extraMetrics: state.cols.filter((m) => !DEFAULT_METRIC_COLUMNS.includes(m as never)).map((metric) => ({ metric })),
		includeTotalCount: true,
		filter: {
			scope,
			contentID: state.contentId ?? undefined,
			contentTypes: breakoutTypes(state),
			search: state.q || undefined,
			metricRanges:
				ranges.length > 0
					? ranges.map((r) => ({
							metric: { metric: r.metric },
							...(r.min !== undefined ? { min: displayToStorageBound('AVG', r.min) } : {}),
							...(r.max !== undefined ? { max: displayToStorageBound('AVG', r.max) } : {}),
						}))
					: undefined,
		},
	};
}

/** The URL names the title sort NAME; the grid and the picker know it as the Item column. */
const toCol = (sort: string) => (sort === 'NAME' ? 'item' : sort);

/** The sorts in priority order, by grid column id. */
export function sortList(state: PerspectivesUrlState): SortSpec[] {
	const rollup = state.tab === 'content';
	const primary = rollup ? state.sort : state.pSort;
	if (!primary) return [];
	const dir = (rollup ? state.dir : state.pDir) === 'ASC' ? 'asc' : 'desc';
	const first: SortSpec = { col: toCol(primary), dir };
	return state.mode === 'loaded' ? [first, ...state.then.filter((s) => s.col !== first.col)] : [first];
}

/** The URL change for a new sort list. The server takes one sort, so All keeps the first. */
export function sortPatch(state: PerspectivesUrlState, list: readonly SortSpec[]): Partial<PerspectivesUrlState> {
	const [first, ...rest] = list;
	const sort = first ? (first.col === 'item' ? 'NAME' : first.col) : '';
	const dir = first?.dir === 'asc' ? 'ASC' : 'DESC';
	const then = state.mode === 'loaded' ? rest : [];
	return state.tab === 'content' ? { sort, dir, then } : { pSort: sort, pDir: dir, then };
}

/** Blanks last in both directions; text compares as people read it. */
function loadedComparator(a: unknown, b: unknown, _x: unknown, _y: unknown, descending: boolean): number {
	const blankA = a === null || a === undefined || a === '';
	const blankB = b === null || b === undefined || b === '';
	if (blankA || blankB) return blankA && blankB ? 0 : (blankA ? 1 : -1) * (descending ? -1 : 1);
	return typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b));
}

/** Columns the server can neither sort nor filter, so only the loaded rows can. */
const LOADED_ONLY_FILTERS: Record<string, string> = {
	contributors: 'agNumberColumnFilter',
	content: 'agTextColumnFilter',
	owner: 'agTextColumnFilter',
	review: 'agTextColumnFilter',
	feelings: 'agTextColumnFilter',
	UPDATED_AT: 'agTextColumnFilter',
};

/** In Loaded mode the grid itself sorts and filters; in All the columns stay as built. */
export function withMode<Row>(defs: ColDef<Row>[], loaded: boolean): ColDef<Row>[] {
	if (!loaded) return defs;
	return defs.map((def) => {
		const filter = LOADED_ONLY_FILTERS[def.colId ?? ''];
		const sortable = filter !== undefined || def.sortable === true;
		return {
			...def,
			...(filter ? { filter } : {}),
			// The rollup has width to spare for the count's arrow and funnel. The breakout has none:
			// there a heading may shorten rather than push a column off screen.
			...(def.colId === 'contributors'
				? { minWidth: Math.max(def.minWidth ?? 0, headerMinWidth(def.headerName ?? '')) }
				: {}),
			...(sortable ? { sortable, comparator: loadedComparator } : {}),
		};
	});
}
