import type { ColDef, ICellRendererParams, IHeaderComp, IHeaderParams } from '@ag-grid-community/core';
import type { ContentFilterInput } from '#lib/queries/content/index.js';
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
import { aggregatorFor, type MetricRangeFilter, type PerspectivesUrlState } from '#lib/utils/perspectivesMetrics/urlState.js';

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

export interface MetricHeaderParams extends IHeaderParams<ContentMetricsRow> {
	metric: PerspectiveMetric;
	label: string;
	aggregator: MetricAggregator;
	sortDir?: 'ASC' | 'DESC' | null;
	onToggleSort?: (metric: PerspectiveMetric) => void;
	onOpenAggregatorMenu?: (metric: PerspectiveMetric, anchorRect: DOMRect) => void;
}

/**
 * AG Grid header component for metric columns: label button toggles sort,
 * active sort arrow indicates direction, and the aggregator chip opens the measure menu.
 */
export class MetricHeaderComponent implements IHeaderComp {
	private eGui!: HTMLElement;
	private labelBtn!: HTMLButtonElement;
	private labelSpan!: HTMLSpanElement;
	private arrowSpan!: HTMLSpanElement;
	private chipBtn!: HTMLButtonElement;
	private params!: MetricHeaderParams;

	init(params: MetricHeaderParams): void {
		this.params = params;
		this.eGui = document.createElement('div');
		this.eGui.className = 'flex items-center justify-end gap-1.5 w-full h-full min-w-0 font-sans';

		this.labelBtn = document.createElement('button');
		this.labelBtn.type = 'button';
		this.labelBtn.className =
			'inline-flex items-center gap-1 min-w-0 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground hover:text-foreground transition-colors cursor-pointer truncate';
		this.labelBtn.addEventListener('click', (e) => {
			e.stopPropagation();
			if (this.params.onToggleSort) {
				this.params.onToggleSort(this.params.metric);
			} else {
				this.params.progressSort?.(e.shiftKey);
			}
		});

		this.labelSpan = document.createElement('span');
		this.labelSpan.className = 'truncate';

		this.arrowSpan = document.createElement('span');
		this.arrowSpan.className = 'shrink-0 text-foreground text-[11px] leading-none';
		this.arrowSpan.setAttribute('aria-hidden', 'true');

		this.labelBtn.appendChild(this.labelSpan);
		this.labelBtn.appendChild(this.arrowSpan);

		this.chipBtn = document.createElement('button');
		this.chipBtn.type = 'button';
		this.chipBtn.className =
			'shrink-0 inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium lowercase tracking-normal bg-background/80 text-muted-foreground border border-border hover:text-foreground hover:border-foreground/30 transition-colors cursor-pointer leading-none';
		this.chipBtn.addEventListener('mousedown', (e) => e.stopPropagation());
		this.chipBtn.addEventListener('click', (e) => {
			e.stopPropagation();
			const rect = this.chipBtn.getBoundingClientRect();
			this.params.onOpenAggregatorMenu?.(this.params.metric, rect);
		});

		this.eGui.appendChild(this.labelBtn);
		this.eGui.appendChild(this.chipBtn);
		this.renderState();
	}

	private renderState(): void {
		const { label, aggregator, sortDir, metric } = this.params;
		this.labelSpan.textContent = label.toUpperCase();
		this.labelBtn.setAttribute('aria-label', `Sort by ${label}`);

		const colSort = this.params.column?.getSort?.();
		const activeDir = sortDir ?? (colSort === 'asc' ? 'ASC' : colSort === 'desc' ? 'DESC' : null);
		if (activeDir === 'ASC' || activeDir === 'DESC') {
			this.arrowSpan.textContent = activeDir === 'ASC' ? '↑' : '↓';
			this.arrowSpan.hidden = false;
			this.labelBtn.classList.add('text-foreground');
		} else {
			this.arrowSpan.textContent = '';
			this.arrowSpan.hidden = true;
			this.labelBtn.classList.remove('text-foreground');
		}

		const aggDef = getAggregatorDefinition(aggregator);
		this.chipBtn.textContent = `${aggDef.chip} ▾`;
		this.chipBtn.setAttribute('aria-label', `Change ${metric.toLowerCase()} measure (${aggDef.label})`);
	}

	getGui(): HTMLElement {
		return this.eGui;
	}

	refresh(params: MetricHeaderParams): boolean {
		this.params = params;
		this.renderState();
		return true;
	}
}

export interface MetricCellRendererOptions {
	columnIndex: number;
	aggregator: MetricAggregator | (() => MetricAggregator);
	scope: ContentMetricsScope | (() => ContentMetricsScope);
}

/** Creates an AG Grid cell renderer for a metric column with value, contested flag, spread bar, and sample n. */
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
		const showSampleCount = Boolean(cell && agg !== 'COUNT' && cell.n > 0);

		if (showBar || showSampleCount) {
			const bottomLine = document.createElement('div');
			bottomLine.className = 'flex items-center justify-end gap-1.5 mt-0.5 leading-none';
			if (showBar && cell) bottomLine.appendChild(createSpreadBar(cell, contested));
			if (showSampleCount && cell) {
				const nEl = document.createElement('span');
				nEl.textContent = `n ${cell.n}`;
				nEl.className = cell.lowSample
					? 'font-sans text-[10px] tabular-nums italic text-muted-foreground/70'
					: 'font-sans text-[10px] tabular-nums text-muted-foreground';
				if (cell.lowSample) nEl.title = 'Small sample (<3)';
				bottomLine.appendChild(nEl);
			}
			container.appendChild(bottomLine);
		}

		return container;
	};
}

export interface ItemCellRendererOptions {
	onOpenDetails: (contentId: string) => void;
	onDrillDown: (contentId: string, contentName: string) => void;
}

/** Creates an AG Grid cell renderer for the Item column: type badge, title, and perspective drill-down. */
export function createItemCellRenderer(options: ItemCellRendererOptions) {
	return (params: ICellRendererParams<ContentMetricsRow>): HTMLElement => {
		const row = params.data;
		const container = document.createElement('div');
		container.className = 'flex flex-col justify-center h-full w-full min-w-0 py-1 font-sans';
		if (!row) return container;

		const { content, contributors, minePerspectiveID } = row;
		const displayTitle = content.displayTitle || content.name;

		const topRow = document.createElement('div');
		topRow.className = 'flex items-center gap-2 min-w-0';

		const badge = document.createElement('span');
		badge.textContent = CONTENT_TYPE_SHORT[content.contentType] ?? content.contentType.slice(0, 2).toUpperCase();
		badge.className =
			'shrink-0 inline-flex items-center justify-center rounded px-1.5 py-0.5 text-[10px] font-sans font-semibold tracking-wide bg-muted text-foreground border border-border leading-none';

		const titleBtn = document.createElement('button');
		titleBtn.type = 'button';
		titleBtn.textContent = displayTitle;
		titleBtn.className =
			'font-medium text-foreground hover:text-primary truncate text-left text-[13px] leading-snug cursor-pointer min-w-0 flex-1';
		titleBtn.addEventListener('click', (e) => {
			e.stopPropagation();
			options.onOpenDetails(content.id);
		});

		topRow.appendChild(badge);
		topRow.appendChild(titleBtn);
		container.appendChild(topRow);

		const subLine = document.createElement('div');
		subLine.className = 'flex items-center gap-1.5 text-[11px] font-sans text-muted-foreground leading-tight mt-0.5 min-w-0';

		const typeLabel = document.createElement('span');
		typeLabel.textContent = CONTENT_TYPE_LABEL[content.contentType] ?? content.contentType;
		typeLabel.className = 'shrink-0';
		subLine.appendChild(typeLabel);

		const dot = document.createElement('span');
		dot.textContent = '·';
		dot.className = 'shrink-0 text-muted-foreground/60';
		dot.setAttribute('aria-hidden', 'true');
		subLine.appendChild(dot);

		if (contributors === 0 && !minePerspectiveID) {
			const emptyBtn = document.createElement('button');
			emptyBtn.type = 'button';
			emptyBtn.disabled = true;
			emptyBtn.textContent = 'No perspectives yet';
			emptyBtn.className = 'text-muted-foreground/70 truncate cursor-default';
			subLine.appendChild(emptyBtn);
		} else {
			const drillBtn = document.createElement('button');
			drillBtn.type = 'button';
			drillBtn.textContent =
				contributors > 0
					? `${contributors} ${contributors === 1 ? 'perspective' : 'perspectives'} ›`
					: 'Your perspective ›';
			drillBtn.className = 'text-muted-foreground hover:text-primary transition-colors truncate cursor-pointer';
			drillBtn.addEventListener('click', (e) => {
				e.stopPropagation();
				options.onDrillDown(content.id, displayTitle);
			});
			subLine.appendChild(drillBtn);
		}

		container.appendChild(subLine);
		return container;
	};
}

export interface PerspectizeCellRendererOptions {
	onOpenPerspective: (contentId: string, contentName: string, minePerspectiveId: string | null) => void;
}

/** Creates an AG Grid cell renderer for the Perspectize action column (+ or filled dot). */
export function createPerspectizeCellRenderer(options: PerspectizeCellRendererOptions) {
	return (params: ICellRendererParams<ContentMetricsRow>): HTMLElement => {
		const row = params.data;
		const container = document.createElement('div');
		container.className = 'flex items-center justify-center h-full w-full font-sans';
		if (!row) return container;

		const hasMine = row.minePerspectiveID != null;
		const btn = document.createElement('button');
		btn.type = 'button';
		btn.textContent = hasMine ? '◉' : '+';
		btn.setAttribute('aria-label', hasMine ? 'Edit your perspective' : 'Add perspective');
		btn.title = hasMine ? 'Edit your perspective' : 'Add perspective';
		btn.className = hasMine
			? 'inline-flex items-center justify-center size-7 rounded-full border border-primary/40 bg-primary/15 text-primary text-sm leading-none hover:bg-primary/25 transition-colors cursor-pointer'
			: 'inline-flex items-center justify-center size-7 rounded-full border border-transparent text-muted-foreground hover:text-foreground hover:bg-muted text-base font-medium leading-none transition-colors cursor-pointer';
		btn.addEventListener('click', (e) => {
			e.stopPropagation();
			options.onOpenPerspective(row.content.id, row.content.displayTitle || row.content.name, row.minePerspectiveID);
		});

		container.appendChild(btn);
		return container;
	};
}

/** Builds GraphQL variables for `useContentMetrics` from URL state and cursor pagination. */
export function buildContentMetricsArgs(
	urlState: PerspectivesUrlState,
	cursorState: { after: string | null; before: string | null },
	pageSize: number,
): ContentMetricsArgs {
	const filter: ContentFilterInput = {};
	const q = urlState.q.trim();
	if (q) filter.search = q;
	if (urlState.types.length > 0) filter.contentTypes = urlState.types;

	const columnRanges = urlState.ranges
		.filter((r) => r.min !== undefined || r.max !== undefined)
		.map((r) => {
			const agg = aggregatorFor(urlState, r.metric);
			return {
				column: { metric: { metric: r.metric }, aggregator: agg },
				...(r.min !== undefined ? { min: displayToStorageBound(agg, r.min) } : {}),
				...(r.max !== undefined ? { max: displayToStorageBound(agg, r.max) } : {}),
			};
		});

	const sort = isNonFeelingMetric(urlState.sort)
		? { column: { metric: { metric: urlState.sort }, aggregator: aggregatorFor(urlState, urlState.sort) }, order: urlState.dir }
		: { contentField: urlState.sort, order: urlState.dir };

	return {
		columns: urlState.cols.map((metric) => ({ metric: { metric }, aggregator: aggregatorFor(urlState, metric) })),
		filter: Object.keys(filter).length > 0 ? filter : undefined,
		columnRanges: columnRanges.length > 0 ? columnRanges : undefined,
		minContributors: urlState.unrated ? 0 : 1,
		sort,
		...(cursorState.before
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
	onOpenPerspective: (contentId: string, contentName: string, minePerspectiveId: string | null) => void;
	onOpenDetails: (contentId: string) => void;
	onDrillDown: (contentId: string, contentName: string) => void;
	onToggleSort: (metric: PerspectiveMetric) => void;
	onOpenAggregatorMenu: (metric: PerspectiveMetric, anchorRect: DOMRect) => void;
}): ColDef<ContentMetricsRow>[] {
	const { urlState, onOpenPerspective, onOpenDetails, onDrillDown, onToggleSort, onOpenAggregatorMenu } = opts;
	const fixedCols: ColDef<ContentMetricsRow>[] = [
		{
			colId: 'perspectize',
			headerName: '',
			width: 48,
			minWidth: 48,
			maxWidth: 48,
			pinned: 'left',
			sortable: false,
			resizable: false,
			cellRenderer: createPerspectizeCellRenderer({ onOpenPerspective }),
		},
		{
			colId: 'item',
			headerName: 'Item',
			minWidth: 240,
			flex: 2,
			pinned: 'left',
			sortable: false,
			cellRenderer: createItemCellRenderer({ onOpenDetails, onDrillDown }),
		},
	];

	const metricCols: ColDef<ContentMetricsRow>[] = urlState.cols.map((metric, idx) => {
		const label = getMetricDefinition(metric)?.label ?? metric;
		const agg = aggregatorFor(urlState, metric);
		const sortDir = urlState.sort === metric ? urlState.dir : null;
		return {
			colId: metric,
			headerName: label,
			minWidth: metricColumnMinWidth(label),
			flex: 1,
			type: 'rightAligned',
			sortable: false,
			headerComponent: MetricHeaderComponent,
			headerComponentParams: { metric, label, aggregator: agg, sortDir, onToggleSort, onOpenAggregatorMenu },
			cellRenderer: createMetricCellRenderer({
				columnIndex: idx,
				aggregator: () => aggregatorFor(urlState, metric),
				scope: () => urlState.scope,
			}),
		};
	});

	return [...fixedCols, ...metricCols];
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
