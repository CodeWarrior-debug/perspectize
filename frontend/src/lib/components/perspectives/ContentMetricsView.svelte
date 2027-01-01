<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import AgGridSvelte5Component from 'ag-grid-svelte5';
	import { ClientSideRowModelModule } from '@ag-grid-community/client-side-row-model';
	import type { CellClickedEvent, CellMouseOutEvent, CellMouseOverEvent, GridOptions } from '@ag-grid-community/core';
	import ArrowDownIcon from '@lucide/svelte/icons/arrow-down';
	import ArrowUpIcon from '@lucide/svelte/icons/arrow-up';
	import XIcon from '@lucide/svelte/icons/x';
	import type { ContentMetricsRow, MetricCell } from '#lib/queries/metrics/index.js';
	import { useAuthState } from '#lib/auth/useAuthState.js';
	import { useContentMetrics } from '#lib/queries/metrics/useContentMetrics.js';
	import { LIBRARY_GRID_THEME } from '#lib/utils/grid-theme.js';
	import { createGridHandle } from '#lib/utils/gridHandle.svelte.js';
	import { useCardMode } from '#lib/utils/responsive.svelte.js';
	import {
		getMetricDefinition,
		isNonFeelingMetric,
		type MetricAggregator,
		type PerspectiveMetric,
	} from '#lib/utils/perspectivesMetrics/registry.js';
	import {
		aggregatorFor,
		rangesAfterAggregatorChange,
		typeFilters,
		type PerspectivesUrlState,
	} from '#lib/utils/perspectivesMetrics/urlState.js';
	import ColumnRelevanceCallout from '#lib/components/ColumnRelevanceCallout.svelte';
	import { showColumnRelevanceCallout } from '#lib/utils/grid-config.js';
	import { showGridFilters, showSorts, sortsFromColumnState, syncGridFilters } from './gridFilters.js';
	import { createPaging } from './paging.svelte.js';
	import PerspectivesFooter from './PerspectivesFooter.svelte';
	import { sortList, sortPatch, withMode } from './tableState.js';
	import ContentMetricsCards from './ContentMetricsCards.svelte';
	import ContentMetricsEmpty from './ContentMetricsEmpty.svelte';
	import MeasuresPickerDialog from './MeasuresPickerDialog.svelte';
	import MetricAggregatorMenu from './MetricAggregatorMenu.svelte';
	import MetricCellTooltip from './MetricCellTooltip.svelte';
	import {
		buildContentFilterChips,
		buildContentMetricsArgs,
		buildContentMetricsColumnDefs,
	} from './metricCellRenderers.js';

	interface TooltipState {
		row: ContentMetricsRow;
		metric: PerspectiveMetric;
		aggregator: MetricAggregator;
		cell: MetricCell;
		anchorRect: DOMRect;
		cellEl: HTMLElement | null;
		pinned: boolean;
	}

	let {
		urlState,
		viewerId,
		onUpdateState,
		onDrillDown,
		onOpenDetails,
		onOpenPerspective,
		measuresOpen,
		onOpenMeasures,
		onCloseMeasures,
	}: {
		urlState: PerspectivesUrlState;
		viewerId: string | null;
		onUpdateState: (patch: Partial<PerspectivesUrlState>) => void;
		onDrillDown: (row: ContentMetricsRow) => void;
		onOpenDetails: (contentId: string) => void;
		onOpenPerspective: (contentId: string, contentName: string, minePerspectiveId: string | null) => void;
		measuresOpen: boolean;
		onOpenMeasures: () => void;
		onCloseMeasures: () => void;
	} = $props();

	const card = useCardMode();
	const cardMode = $derived(card.current);
	const grid = createGridHandle<ContentMetricsRow>();
	const modules = [ClientSideRowModelModule];
	const paging = createPaging();
	let shownCount = $state(0);
	let exporting = $state(false);
	// Card mode has no grid to sort or filter with, so the server does both there.
	const requestState = $derived(cardMode ? { ...urlState, mode: 'all' as const, then: [] } : urlState);
	const loaded = $derived(requestState.mode === 'loaded');

	// Any change to what is asked for starts again at page 1.
	const criteria = $derived(
		JSON.stringify([buildContentMetricsArgs(requestState, { after: null, before: null }, urlState.size), viewerId]),
	);
	let lastCriteria = '';
	$effect(() => {
		if (lastCriteria !== '' && criteria !== lastCriteria) paging.reset();
		lastCriteria = criteria;
	});

	const auth = useAuthState();
	// Asks for sign-in only once auth has settled, so a signed-in viewer never sees it while Me loads.
	const isSignedOutMine = $derived(urlState.scope === 'MINE' && auth.isLoaded && auth.userId === null);
	const metricsArgs = $derived(
		buildContentMetricsArgs(requestState, { after: paging.after, before: null }, urlState.size),
	);
	const query = useContentMetrics(
		() => metricsArgs,
		() => !isSignedOutMine,
	);

	// The URL state the rows on screen were fetched for; columns follow it, not the live URL.
	let shown = $state.raw(untrack(() => urlState));
	$effect.pre(() => {
		if (!query.isPlaceholderData) shown = urlState;
	});

	const pageData = $derived(query.data?.contentMetrics);
	const rows = $derived<ContentMetricsRow[]>(pageData?.items ?? []);
	$effect(() => paging.record(pageData?.pageInfo, query.isPlaceholderData));
	const totalCount = $derived(pageData?.totalCount ?? null);

	let aggMenu = $state<{ metric: PerspectiveMetric; anchorRect: DOMRect } | null>(null);

	function handleOpenAggregatorMenu(metric: PerspectiveMetric, anchorRect: DOMRect) {
		aggMenu = aggMenu?.metric === metric ? null : { metric, anchorRect };
	}

	function handleSelectAggregator(metric: PerspectiveMetric, agg: MetricAggregator) {
		const next = { ...urlState.aggs };
		if (agg === 'AVG') delete next[metric];
		else next[metric] = agg;
		aggMenu = null;
		onUpdateState({ aggs: next, ranges: rangesAfterAggregatorChange(urlState, next) });
	}

	function handleApplyAllAggregators(agg: MetricAggregator) {
		const next: Partial<Record<PerspectiveMetric, MetricAggregator>> = {};
		if (agg !== 'AVG') {
			for (const col of urlState.cols) next[col] = agg;
		}
		aggMenu = null;
		onUpdateState({ aggs: next, ranges: rangesAfterAggregatorChange(urlState, next) });
	}

	function handleToggleMetricSort(metric: PerspectiveMetric) {
		const dir = urlState.sort === metric && urlState.dir === 'DESC' ? 'asc' : 'desc';
		onUpdateState(sortPatch(urlState, [{ col: metric, dir }]));
	}

	let tooltip = $state<TooltipState | null>(null);
	let hoverOpenTimer: ReturnType<typeof setTimeout> | undefined;
	let hoverCloseTimer: ReturnType<typeof setTimeout> | undefined;

	function closeTooltip() {
		clearTimeout(hoverOpenTimer);
		clearTimeout(hoverCloseTimer);
		tooltip = null;
	}

	function scheduleHoverClose() {
		clearTimeout(hoverCloseTimer);
		hoverCloseTimer = setTimeout(() => {
			if (tooltip && !tooltip.pinned) tooltip = null;
		}, 150);
	}

	function cellContext(event: { data?: ContentMetricsRow; colDef?: { colId?: string }; event?: Event | null }) {
		const colId = event.colDef?.colId;
		if (!colId || !isNonFeelingMetric(colId) || !event.data) return null;
		const idx = shown.cols.indexOf(colId);
		const cell = idx >= 0 ? event.data.cells[idx] : undefined;
		const cellEl = (event.event?.target as HTMLElement | null)?.closest<HTMLElement>('.ag-cell') ?? null;
		return cell && cellEl ? { row: event.data, metric: colId, cell, cellEl } : null;
	}

	function toTooltipState(ctx: NonNullable<ReturnType<typeof cellContext>>, pinned: boolean): TooltipState {
		return {
			row: ctx.row,
			metric: ctx.metric,
			aggregator: aggregatorFor(shown, ctx.metric),
			cell: ctx.cell,
			anchorRect: ctx.cellEl.getBoundingClientRect(),
			cellEl: ctx.cellEl,
			pinned,
		};
	}

	function handleCellMouseOver(e: CellMouseOverEvent<ContentMetricsRow>) {
		if (tooltip?.pinned) return;
		clearTimeout(hoverCloseTimer);
		const ctx = cellContext(e);
		if (!ctx || tooltip?.cellEl === ctx.cellEl) {
			clearTimeout(hoverOpenTimer);
			return;
		}
		clearTimeout(hoverOpenTimer);
		hoverOpenTimer = setTimeout(() => {
			if (!tooltip?.pinned) tooltip = toTooltipState(ctx, false);
		}, 300);
	}

	function handleCellMouseOut(_e: CellMouseOutEvent<ContentMetricsRow>) {
		clearTimeout(hoverOpenTimer);
		if (tooltip && !tooltip.pinned) scheduleHoverClose();
	}

	function handleCellClicked(e: CellClickedEvent<ContentMetricsRow>) {
		if (e.colDef.colId === 'perspectize' && e.data) {
			const { content, minePerspectiveID } = e.data;
			onOpenPerspective(content.id, content.displayTitle || content.name, minePerspectiveID);
			return;
		}
		const ctx = cellContext(e);
		if (!ctx) return;
		clearTimeout(hoverOpenTimer);
		clearTimeout(hoverCloseTimer);
		tooltip = tooltip?.pinned && tooltip.cellEl === ctx.cellEl ? null : toTooltipState(ctx, true);
	}

	onDestroy(closeTooltip);
	$effect(() => {
		void rows;
		closeTooltip();
	});

	function currentColDefs() {
		const defs = buildContentMetricsColumnDefs({ urlState: shown, onOpenDetails, onDrillDown });
		return withMode(defs, loaded);
	}

	const gridOptions: GridOptions<ContentMetricsRow> = {
		columnDefs: currentColDefs(),
		defaultColDef: { resizable: true },
		rowHeight: 54,
		headerHeight: 46,
		suppressMultiSort: true,
		onSortChanged: (e) => {
			// Sorts the page applies itself also raise this, and would write over the URL.
			if (e.source !== 'uiColumnSorted') return;
			const next = sortsFromColumnState(e.api.getColumnState());
			if (JSON.stringify(next) !== JSON.stringify(sortList(urlState))) onUpdateState(sortPatch(urlState, next));
		},
		onModelUpdated: (e) => (shownCount = e.api.getDisplayedRowCount()),
		suppressMovableColumns: false,
		domLayout: 'normal',
		suppressCellFocus: true,
		suppressNoRowsOverlay: true,
		getRowId: (params) => params.data.content.id,
		onCellMouseOver: handleCellMouseOver,
		onCellMouseOut: handleCellMouseOut,
		onCellClicked: handleCellClicked,
		onBodyScroll: () => closeTooltip(),
		onFilterChanged: (e) => {
			shownCount = e.api.getDisplayedRowCount();
			syncGridFilters(e.api, { ...urlState, shown: shown.cols, aggs: shown.aggs }, onUpdateState);
		},
		...grid.options(),
	};

	const columnStateKey = $derived(JSON.stringify([shown.cols, shown.aggs, shown.sort, shown.dir, shown.scope, loaded]));

	$effect(() => {
		void columnStateKey;
		if (!grid.ready || !grid.api) return;
		const nextCols = currentColDefs();
		return grid.afterFrame((api) => {
			api.setGridOption('suppressMultiSort', !loaded);
			api.setGridOption('columnDefs', nextCols);
			api.refreshHeader();
			api.refreshCells({ force: true });
		});
	});

	$effect(() => {
		const { types, ranges } = urlState;
		const sorts = sortList(urlState);
		const keepOthers = loaded;
		void columnStateKey;
		if (!grid.ready || !grid.api) return;
		return grid.afterFrame((api) => {
			showGridFilters(api, types, ranges, keepOthers);
			showSorts(api, sorts);
		});
	});

	function handleHeaderChip(e: MouseEvent) {
		const chip = (e.target as HTMLElement).closest<HTMLElement>('[data-agg-chip]');
		if (chip) handleOpenAggregatorMenu(chip.dataset.aggChip as PerspectiveMetric, chip.getBoundingClientRect());
	}

	const filterChips = $derived(buildContentFilterChips(urlState, onUpdateState));
	const hasActiveFilters = $derived(filterChips.length > 0);
	const clearAllFilters = () => onUpdateState({ q: '', types: [], ranges: [], unrated: false });
	const sortOptions = $derived([
		...urlState.cols.map((m) => ({ value: m, label: getMetricDefinition(m)?.label ?? m })),
		{ value: 'CREATED_AT', label: 'Date added' },
		{ value: 'NAME', label: 'Title' },
		{ value: 'UPDATED_AT', label: 'Recently updated' },
	]);
</script>

<div class="flex flex-col flex-1 min-h-0 font-sans" aria-busy={query.isPlaceholderData}>
	{#if hasActiveFilters}
		<div class="shrink-0 flex flex-wrap items-center gap-1.5 px-3 py-2 border-b border-border bg-muted/20 text-xs">
			{#each filterChips as chip (chip.key)}
				<button
					type="button"
					onclick={chip.remove}
					class="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-0.5 text-foreground hover:bg-accent tabular-nums cursor-pointer"
				>
					<span>{chip.label}</span>
					<XIcon class="size-3 text-muted-foreground" aria-hidden="true" />
				</button>
			{/each}
			<button
				type="button"
				onclick={clearAllFilters}
				class="ml-1 text-xs font-medium text-muted-foreground hover:text-foreground underline underline-offset-2 cursor-pointer"
			>
				Clear all
			</button>
		</div>
	{/if}

	{#if !cardMode && showColumnRelevanceCallout(typeFilters(urlState.types).type)}
		<ColumnRelevanceCallout
			disabled={!grid.ready}
			onPickType={() => grid.api?.showColumnFilter('type')}
			onChooseColumns={onOpenMeasures}
		/>
	{/if}

	{#if cardMode && !exporting}
		<div
			class="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-border bg-background text-xs"
		>
			<div class="flex items-center gap-1.5">
				<label for="mobile-metrics-sort" class="text-muted-foreground">Sort</label>
				<select
					id="mobile-metrics-sort"
					value={urlState.sort}
					onchange={(e) => onUpdateState({ sort: e.currentTarget.value })}
					class="rounded-md border border-input bg-background px-2 py-1 text-xs text-foreground"
				>
					{#each sortOptions as opt (opt.value)}
						<option value={opt.value}>{opt.label}</option>
					{/each}
				</select>
				<button
					type="button"
					aria-label="Toggle sort direction"
					onclick={() => onUpdateState({ dir: urlState.dir === 'DESC' ? 'ASC' : 'DESC' })}
					class="inline-flex items-center justify-center rounded-md border border-input bg-background p-1 text-foreground hover:bg-accent cursor-pointer"
				>
					{#if urlState.dir === 'ASC'}
						<ArrowUpIcon class="size-3.5" aria-hidden="true" />
					{:else}
						<ArrowDownIcon class="size-3.5" aria-hidden="true" />
					{/if}
				</button>
			</div>
		</div>
	{/if}

	{#if isSignedOutMine}
		<div class="flex-1 flex items-center justify-center px-4 py-12 text-center">
			<div class="max-w-sm space-y-2">
				<p class="text-sm font-medium text-foreground">Sign in to see your own ratings by content</p>
				<p class="text-xs text-muted-foreground">
					Switch to Everyone or sign in to view your personal ratings across items.
				</p>
			</div>
		</div>
	{:else if query.isPending}
		<div class="flex-1 p-4 space-y-3" aria-busy="true" aria-label="Loading content metrics">
			{#each [0, 1, 2, 3, 4, 5] as rowIdx (rowIdx)}
				<div class="h-12 w-full rounded-md bg-muted/60 animate-pulse"></div>
			{/each}
		</div>
	{:else if query.isError}
		<div class="flex-1 flex items-center justify-center px-4 py-12 text-center">
			<div class="space-y-3">
				<p class="text-sm text-muted-foreground">Failed to load content metrics. Please try again.</p>
				<button
					type="button"
					onclick={() => query.refetch()}
					class="rounded-md border border-input bg-background px-4 py-1.5 text-xs font-medium text-foreground hover:bg-accent cursor-pointer"
				>
					Retry
				</button>
			</div>
		</div>
	{:else if rows.length === 0}
		<ContentMetricsEmpty
			filtered={hasActiveFilters}
			unrated={urlState.unrated}
			onIncludeUnrated={() => onUpdateState({ unrated: true })}
			onClearFilters={clearAllFilters}
		/>
	{:else if cardMode && !exporting}
		<div class="flex-1 min-h-0 overflow-y-auto">
			<ContentMetricsCards
				{rows}
				cols={shown.cols}
				aggs={shown.aggs}
				scope={shown.scope}
				sort={shown.sort}
				onSortByMetric={handleToggleMetricSort}
				onChangeAggregator={handleSelectAggregator}
				{onOpenDetails}
				{onDrillDown}
				{onOpenPerspective}
			/>
		</div>
	{:else}
		{#if loaded && shownCount === 0}
			<p class="shrink-0 px-4 py-2 text-sm text-muted-foreground">No loaded rows match the column filters.</p>
		{/if}
		<div
			data-testid="perspectives-metrics-grid"
			class="activity-grid perspectives-grid chip-headers flex-1 min-h-0 transition-opacity {query.isPlaceholderData
				? 'opacity-60'
				: ''}"
			style="--ag-row-height: 54px; --ag-header-height: 46px;"
			role="presentation"
			onclick={handleHeaderChip}
		>
			<AgGridSvelte5Component {gridOptions} rowData={rows} theme={LIBRARY_GRID_THEME} {modules} />
		</div>
	{/if}

	<PerspectivesFooter
		{urlState}
		{onUpdateState}
		{grid}
		{paging}
		total={isSignedOutMine ? 0 : totalCount}
		shownCount={cardMode ? rows.length : shownCount}
		{cardMode}
		loading={query.isPending || query.isPlaceholderData}
		onColumns={onOpenMeasures}
		bind:exporting
	/>
</div>

{#if aggMenu}
	<MetricAggregatorMenu
		metric={aggMenu.metric}
		current={aggregatorFor(urlState, aggMenu.metric)}
		anchorRect={aggMenu.anchorRect}
		onSelect={(agg) => handleSelectAggregator(aggMenu!.metric, agg)}
		onApplyAll={handleApplyAllAggregators}
		onClose={() => (aggMenu = null)}
	/>
{/if}

{#if tooltip}
	<MetricCellTooltip
		row={tooltip.row}
		metric={tooltip.metric}
		aggregator={tooltip.aggregator}
		cell={tooltip.cell}
		scope={shown.scope}
		anchorRect={tooltip.anchorRect}
		anchorEl={tooltip.cellEl}
		pinned={tooltip.pinned}
		onEnter={() => clearTimeout(hoverCloseTimer)}
		onLeave={() => {
			if (!tooltip?.pinned) {
				clearTimeout(hoverCloseTimer);
				hoverCloseTimer = setTimeout(() => tooltip && !tooltip.pinned && (tooltip = null), 150);
			}
		}}
		onClose={closeTooltip}
		onDrillDown={() => {
			const target = tooltip;
			closeTooltip();
			if (target) onDrillDown(target.row);
		}}
	/>
{/if}

<MeasuresPickerDialog
	open={measuresOpen}
	{urlState}
	onClose={onCloseMeasures}
	onApply={(patch) => onUpdateState(patch)}
/>
