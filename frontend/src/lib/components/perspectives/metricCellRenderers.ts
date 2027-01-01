import type { ColDef, ICellRendererParams } from '@ag-grid-community/core';
import type { ContentMetricsArgs, ContentMetricsRow, MetricCell } from '#lib/queries/metrics/index.js';
import {
	displayToStorageBound,
	formatMetricValue,
	getAggregatorDefinition,
	getMetricDefinition,
	isContested,
	isNonFeelingMetric,
	metricColumnMinWidth,
	type ContentMetricsScope,
	type MetricAggregator,
	type PerspectiveMetric,
} from '#lib/utils/perspectivesMetrics/registry.js';
import {
	aggregatorFor,
	type MetricRangeFilter,
	type PerspectivesUrlState,
	typeFilters,
} from '#lib/utils/perspectivesMetrics/urlState.js';
import { LOADED_MODE_FIRST } from '#lib/queries/content/libraryList.js';
import { urlParamsToGraphQLFilter } from '#lib/utils/gridUrlState.js';
import { NUMBER_RANGE_FILTER } from './gridFilters.js';
import { metricHeaderTemplate } from './metricHeader.js';
import { buildRollupFixedColumns } from './rollupColumns.js';

export const CONTENT_TYPE_SHORT: Record<string, string> = {
	YOUTUBE_VIDEO: 'YT',
	MOVIE: 'MV',
	BOOK: 'BK',
	CLAIM: 'CL',
	BIBLE_PASSAGE: 'BP',
	WEB_PAGE: 'WP',
	WEBSITE: 'WS',
};

export const CONTENT_TYPE_LABEL: Record<string, string> = {
	YOUTUBE_VIDEO: 'YouTube',
	MOVIE: 'Movie',
	BOOK: 'Book',
	CLAIM: 'Claim',
	BIBLE_PASSAGE: 'Bible passage',
	WEB_PAGE: 'Webpage',
	WEBSITE: 'Website',
};

const SVG_NS = 'http://www.w3.org/2000/svg';

function createContestedFlagSvg(): SVGSVGElement {
	const svg = document.createElementNS(SVG_NS, 'svg');
	svg.setAttribute('width', '11');
	svg.setAttribute('height', '11');
	svg.setAttribute('viewBox', '0 0 24 24');
	svg.setAttribute('fill', 'currentColor');
	svg.setAttribute('aria-label', 'Contested ratings');
	svg.setAttribute('class', 'shrink-0 text-rating-neutral');

	const path = document.createElementNS(SVG_NS, 'path');
	path.setAttribute('d', 'M5 3v18h2v-7h10l-1.5-4.5L17 5H7V3H5z');
	svg.appendChild(path);
	return svg;
}

function createSpreadBar(cell: MetricCell, contested: boolean): HTMLDivElement {
	const minVal = cell.all?.min ?? 0;
	const maxVal = cell.all?.max ?? 0;
	const minPct = Math.max(0, Math.min(100, minVal / 100));
	const maxPct = Math.max(minPct, Math.min(100, maxVal / 100));
	const widthPct = Math.max(3, maxPct - minPct);

	const track = document.createElement('div');
	track.className = 'relative h-1 w-10 rounded-full bg-muted overflow-hidden shrink-0';
	track.setAttribute('aria-hidden', 'true');

	const band = document.createElement('div');
	band.className = `absolute inset-y-0 rounded-full ${contested ? 'bg-rating-neutral/60' : 'bg-primary/40'}`;
	band.style.left = `${minPct}%`;
	band.style.width = `${widthPct}%`;
	track.appendChild(band);

	if (cell.all?.avg != null && Number.isFinite(cell.all.avg)) {
		const avgPct = Math.max(0, Math.min(100, cell.all.avg / 100));
		const tick = document.createElement('div');
		tick.className = 'absolute inset-y-0 w-0.5 bg-foreground';
		tick.style.left = `calc(${avgPct}% - 1px)`;
		track.appendChild(tick);
	}

	return track;
}

export interface MetricCellRendererOptions {
	columnIndex: number;
	aggregator: MetricAggregator | (() => MetricAggregator);
	scope: ContentMetricsScope | (() => ContentMetricsScope);
}

/** Creates an AG Grid cell renderer for a metric column with value, contested flag and spread bar. */
export function createMetricCellRenderer(options: MetricCellRendererOptions) {
	return (
		params: ICellRendererParams<ContentMetricsRow> & {
			columnIndex?: number;
			aggregator?: MetricAggregator;
			scope?: ContentMetricsScope;
		},
	): HTMLElement => {
		const idx = params.columnIndex ?? options.columnIndex;
		const agg =
			params.aggregator ?? (typeof options.aggregator === 'function' ? options.aggregator() : options.aggregator);
		const scope = params.scope ?? (typeof options.scope === 'function' ? options.scope() : options.scope);
		const cell = params.data?.cells?.[idx] ?? null;

		const container = document.createElement('div');
		container.className = 'flex flex-col justify-center items-end h-full w-full py-1 font-sans';

		const topLine = document.createElement('div');
		topLine.className = 'flex items-center justify-end gap-1 leading-tight';

		const contested = Boolean(cell && isContested(cell.all?.stddev, cell.n) && scope === 'EVERYONE');
		if (contested) {
			const flag = createContestedFlagSvg();
			flag.setAttribute('title', 'Contested — high spread across ratings');
			topLine.appendChild(flag);
		}

		const valueEl = document.createElement('span');
		const hasValue = cell?.value != null && Number.isFinite(cell.value);
		valueEl.textContent = formatMetricValue(agg, cell?.value);
		valueEl.className = hasValue
			? 'font-sans text-[13px] font-medium tabular-nums text-foreground'
			: 'font-sans text-[13px] tabular-nums text-muted-foreground';
		topLine.appendChild(valueEl);
		container.appendChild(topLine);

		const showBar = Boolean(
			cell && scope === 'EVERYONE' && cell.n >= 2 && cell.all?.min != null && cell.all?.max != null,
		);

		if (showBar && cell) {
			const bottomLine = document.createElement('div');
			bottomLine.className = 'flex items-center justify-end gap-1.5 mt-0.5 leading-none';
			bottomLine.appendChild(createSpreadBar(cell, contested));
			container.appendChild(bottomLine);
		}

		return container;
	};
}

/** Builds GraphQL variables for `useContentMetrics` from URL state and cursor pagination. */
export function buildContentMetricsArgs(
	urlState: PerspectivesUrlState,
	cursorState: { after: string | null; before: string | null },
	pageSize: number,
): ContentMetricsArgs {
	const filter = urlParamsToGraphQLFilter(typeFilters(urlState.types), urlState.q.trim(), urlState.qFields);

	// Loaded mode filters the shown columns in the grid; a hidden one can only be filtered here.
	const loaded = urlState.mode === 'loaded';
	const columnRanges = urlState.ranges
		.filter((r) => !loaded || !urlState.cols.includes(r.metric))
		.filter((r) => r.min !== undefined || r.max !== undefined)
		.map((r) => {
			const agg = aggregatorFor(urlState, r.metric);
			return {
				column: { metric: { metric: r.metric }, aggregator: agg },
				...(r.min !== undefined ? { min: displayToStorageBound(agg, r.min) } : {}),
				...(r.max !== undefined ? { max: displayToStorageBound(agg, r.max) } : {}),
			};
		});

	// In card layout a Loaded-only sort can reach here; the server does not know it.
	const known = isNonFeelingMetric(urlState.sort) || ['CREATED_AT', 'NAME', 'UPDATED_AT'].includes(urlState.sort);
	const sort =
		loaded || !known
			? { contentField: 'UPDATED_AT', order: 'DESC' as const }
			: isNonFeelingMetric(urlState.sort)
				? {
						column: { metric: { metric: urlState.sort }, aggregator: aggregatorFor(urlState, urlState.sort) },
						order: urlState.dir,
					}
				: { contentField: urlState.sort, order: urlState.dir };

	return {
		columns: urlState.cols.map((metric) => ({ metric: { metric }, aggregator: aggregatorFor(urlState, metric) })),
		filter,
		columnRanges: columnRanges.length > 0 ? columnRanges : undefined,
		minContributors: urlState.unrated ? 0 : 1,
		sort,
		...(loaded
			? { first: LOADED_MODE_FIRST }
			: cursorState.before
				? { last: pageSize, before: cursorState.before }
				: { first: pageSize, ...(cursorState.after ? { after: cursorState.after } : {}) }),
		includeTotalCount: true,
		scope: urlState.scope,
		gatherAll: true,
	};
}

/** Builds the AG Grid column definitions for the Content Metrics grid. */
export function buildContentMetricsColumnDefs(opts: {
	urlState: PerspectivesUrlState;
	onOpenDetails: (contentId: string) => void;
	onDrillDown: (row: ContentMetricsRow) => void;
}): ColDef<ContentMetricsRow>[] {
	const { urlState, onOpenDetails, onDrillDown } = opts;
	const metricCols: ColDef<ContentMetricsRow>[] = urlState.cols.map((metric, idx) => {
		const label = getMetricDefinition(metric)?.label ?? metric;
		const agg = aggregatorFor(urlState, metric);
		return {
			colId: metric,
			headerName: label,
			minWidth: metricColumnMinWidth(label),
			flex: 1,
			type: 'rightAligned',
			sortable: true,
			sortingOrder: ['desc', 'asc'],
			// In All mode the server orders the rows; the grid only has to agree.
			comparator: () => 0,
			...NUMBER_RANGE_FILTER,
			headerComponentParams: { template: metricHeaderTemplate(metric, agg) },
			valueGetter: ({ data }) => {
				const value = data?.cells[idx]?.value;
				return value == null ? null : value / displayToStorageBound(aggregatorFor(urlState, metric), 1);
			},
			valueFormatter: ({ value }) => (value == null ? '' : formatMetricValue(agg, displayToStorageBound(agg, value))),
			cellRenderer: createMetricCellRenderer({
				columnIndex: idx,
				aggregator: () => aggregatorFor(urlState, metric),
				scope: () => urlState.scope,
			}),
		};
	});

	return [...buildRollupFixedColumns({ onOpenDetails, onDrillDown }), ...metricCols];
}

function formatRangeChip(r: MetricRangeFilter, urlState: PerspectivesUrlState): string {
	const label = getMetricDefinition(r.metric)?.label ?? r.metric;
	const aggChip = getAggregatorDefinition(aggregatorFor(urlState, r.metric)).chip;
	if (r.min !== undefined && r.max !== undefined) return `${label} (${aggChip}): ${r.min}–${r.max}`;
	if (r.min !== undefined) return `${label} (${aggChip}) ≥ ${r.min}`;
	return `${label} (${aggChip}) ≤ ${r.max}`;
}

/** Builds removable active-filter chips for the Content Metrics toolbar. */
export function buildContentFilterChips(
	urlState: PerspectivesUrlState,
	onUpdateState: (patch: Partial<PerspectivesUrlState>) => void,
): Array<{ key: string; label: string; remove: () => void }> {
	const chips: Array<{ key: string; label: string; remove: () => void }> = [];
	const q = urlState.q.trim();
	if (q) chips.push({ key: 'q', label: `Search: "${q}"`, remove: () => onUpdateState({ q: '' }) });
	for (const t of urlState.types) {
		chips.push({
			key: `type:${t}`,
			label: CONTENT_TYPE_LABEL[t] ?? t,
			remove: () => onUpdateState({ types: urlState.types.filter((x) => x !== t) }),
		});
	}
	for (const r of urlState.ranges) {
		chips.push({
			key: `range:${r.metric}`,
			label: formatRangeChip(r, urlState),
			remove: () => onUpdateState({ ranges: urlState.ranges.filter((x) => x.metric !== r.metric) }),
		});
	}
	if (urlState.unrated) {
		chips.push({ key: 'unrated', label: 'Include unrated', remove: () => onUpdateState({ unrated: false }) });
	}
	return chips;
}
