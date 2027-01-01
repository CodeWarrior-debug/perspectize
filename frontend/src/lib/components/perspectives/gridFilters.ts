import type { ColumnState, GridApi } from '@ag-grid-community/core';
import {
	isNonFeelingMetric,
	type MetricAggregator,
	type PerspectiveMetric,
} from '#lib/utils/perspectivesMetrics/registry.js';
import type { SortSpec } from '#lib/utils/gridUrlState.js';
import {
	aggregatorFor,
	fitRangeToAggregator,
	type MetricRangeFilter,
	type PerspectivesUrlState,
} from '#lib/utils/perspectivesMetrics/urlState.js';
import { typeFilterModel, typesFromFilterModel } from './typeColumn.js';

interface NumberModel {
	filterType: 'number';
	type: 'greaterThanOrEqual' | 'lessThanOrEqual' | 'inRange';
	filter: number;
	filterTo?: number;
}

/** AG Grid's number filter, limited to at least, at most and between, one condition. */
export const NUMBER_RANGE_FILTER = {
	filter: 'agNumberColumnFilter',
	filterParams: {
		filterOptions: ['greaterThanOrEqual', 'lessThanOrEqual', 'inRange'],
		maxNumConditions: 1,
		inRangeInclusive: true,
		debounceMs: 500,
	},
} as const;

/** The metrics a single rating can be filtered on: a count or spread describes a group of them. */
export function filterableMetrics(
	metrics: readonly PerspectiveMetric[],
	aggs: Partial<Record<PerspectiveMetric, MetricAggregator>>,
): PerspectiveMetric[] {
	return metrics.filter((m) => !['COUNT', 'STDDEV'].includes(aggs[m] ?? 'AVG'));
}

function numberModel({ min, max }: MetricRangeFilter): NumberModel | null {
	if (min !== undefined && max !== undefined)
		return { filterType: 'number', type: 'inRange', filter: min, filterTo: max };
	if (min !== undefined) return { filterType: 'number', type: 'greaterThanOrEqual', filter: min };
	return max !== undefined ? { filterType: 'number', type: 'lessThanOrEqual', filter: max } : null;
}

function rangeFromModel(metric: PerspectiveMetric, model: NumberModel): MetricRangeFilter {
	if (model.type === 'inRange') return { metric, min: model.filter, max: model.filterTo };
	return model.type === 'lessThanOrEqual' ? { metric, max: model.filter } : { metric, min: model.filter };
}

/** The grid filter model for the URL's types and ranges. */
export function gridFilterModel(
	types: readonly string[],
	ranges: readonly MetricRangeFilter[],
): Record<string, unknown> | null {
	const model: Record<string, unknown> = { ...typeFilterModel(types) };
	for (const range of ranges) {
		const entry = numberModel(range);
		if (entry) model[range.metric] = entry;
	}
	return Object.keys(model).length > 0 ? model : null;
}

/** The URL's ranges after a filter change: columns on screen follow the grid, others stay. */
export function rangesFromFilterModel(
	model: Record<string, unknown>,
	shown: readonly PerspectiveMetric[],
	current: readonly MetricRangeFilter[],
): MetricRangeFilter[] {
	const edited = shown.flatMap((metric) => {
		const entry = model[metric] as NumberModel | undefined;
		return entry ? [rangeFromModel(metric, entry)] : [];
	});
	return [...edited, ...current.filter((r) => !shown.includes(r.metric))];
}

const signature = (ranges: readonly MetricRangeFilter[]) =>
	ranges
		.map((r) => `${r.metric}:${r.min ?? ''}..${r.max ?? ''}`)
		.sort()
		.join();

/** Makes the header filters match the URL. */
export function showGridFilters<Row>(
	api: GridApi<Row>,
	types: readonly string[],
	ranges: readonly MetricRangeFilter[],
	/** Loaded mode: filters the URL doesn't hold (owner, feelings…) stay. */
	keepOthers = false,
): void {
	const others = Object.entries(api.getFilterModel()).filter(([key]) => key !== 'type' && !isNonFeelingMetric(key));
	const model = { ...(keepOthers ? Object.fromEntries(others) : {}), ...gridFilterModel(types, ranges) };
	const wanted = Object.keys(model).length > 0 ? model : null;
	const order = (m: object) => JSON.stringify(Object.entries(m).sort(([a], [b]) => a.localeCompare(b)));
	if (order(api.getFilterModel()) !== order(wanted ?? {})) api.setFilterModel(wanted);
}

/** Writes a header filter change to the URL. `types` is null where the type filter doesn't apply. */
export function syncGridFilters<Row>(
	api: GridApi<Row>,
	current: {
		types: readonly string[] | null;
		ranges: readonly MetricRangeFilter[];
		shown: readonly PerspectiveMetric[];
		/** Sets the scale a typed bound is checked against; unset means plain AVG ratings. */
		aggs?: Partial<Record<PerspectiveMetric, MetricAggregator>>;
	},
	onUpdateState: (patch: Partial<PerspectivesUrlState>) => void,
): void {
	const model = api.getFilterModel();
	const patch: Partial<PerspectivesUrlState> = {};
	if (current.types) {
		const types = typesFromFilterModel(model);
		if ([...types].sort().join() !== [...current.types].sort().join()) patch.types = types;
	}
	const aggs = current.aggs ?? {};
	const ranges = rangesFromFilterModel(model, current.shown, current.ranges).flatMap((r) => {
		const fit = fitRangeToAggregator(r, aggregatorFor({ aggs }, r.metric));
		return fit ? [fit] : [];
	});
	if (signature(ranges) !== signature(current.ranges)) patch.ranges = ranges;
	if (Object.keys(patch).length > 0) onUpdateState(patch);
}

/** The grid's sorts after a header click, in priority order. */
export function sortsFromColumnState(state: ColumnState[]): SortSpec[] {
	return state
		.filter((c) => c.sort)
		.sort((a, b) => (a.sortIndex ?? 0) - (b.sortIndex ?? 0))
		.map((c) => ({ col: c.colId, dir: c.sort === 'asc' ? 'asc' : 'desc' }));
}

/** Shows `sorts` on the grid's headers. */
export function showSorts<Row>(api: GridApi<Row>, sorts: readonly SortSpec[]): void {
	api.applyColumnState({
		state: sorts.map((s, sortIndex) => ({ colId: s.col, sort: s.dir, sortIndex })),
		defaultState: { sort: null },
	});
}
