<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import AgGridSvelte5Component from 'ag-grid-svelte5';
	import { ClientSideRowModelModule } from '@ag-grid-community/client-side-row-model';
	import type { CellClickedEvent, CellMouseOutEvent, CellMouseOverEvent, GridOptions } from '@ag-grid-community/core';
	import ArrowDownIcon from '@lucide/svelte/icons/arrow-down';
	import ArrowUpIcon from '@lucide/svelte/icons/arrow-up';
	import XIcon from '@lucide/svelte/icons/x';
	import type { ContentMetricsRow, MetricCell } from '#lib/queries/metrics/index.js';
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
	import { aggregatorFor, typeFilters, type PerspectivesUrlState } from '#lib/utils/perspectivesMetrics/urlState.js';
	import ColumnRelevanceCallout from '#lib/components/ColumnRelevanceCallout.svelte';
	import { showColumnRelevanceCallout } from '#lib/utils/grid-config.js';
	import { showGridFilters, sortFromColumnState, syncGridFilters } from './gridFilters.js';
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

	const PAGE_SIZE = 25;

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
	let cursorState = $state<{ after: string | null; before: string | null }>({ after: null, before: null });

	// Reset cursor pagination whenever filter, sort, scope, columns, aggregators, ranges, or viewer change.
	const queryCriteriaSignature = $derived(
		JSON.stringify({
			scope: urlState.scope,
			q: urlState.q,
			types: urlState.types,
			cols: urlState.cols,
			aggs: urlState.aggs,
			sort: urlState.sort,
			dir: urlState.dir,
			ranges: urlState.ranges,
			unrated: urlState.unrated,
			viewerId,
		}),
	);
	let lastCriteriaSignature = '';
	$effect(() => {
		const sig = queryCriteriaSignature;
		if (lastCriteriaSignature !== '' && sig !== lastCriteriaSignature) {
			cursorState = { after: null, before: null };
		}
		lastCriteriaSignature = sig;
	});

	const isSignedOutMine = $derived(urlState.scope === 'MINE' && !viewerId);
	const metricsArgs = $derived(buildContentMetricsArgs(urlState, cursorState, PAGE_SIZE));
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
	const pageInfo = $derived(pageData?.pageInfo);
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
		onUpdateState({ aggs: next });
	}

	function handleApplyAllAggregators(agg: MetricAggregator) {
		const next: Partial<Record<PerspectiveMetric, MetricAggregator>> = {};
		if (agg !== 'AVG') {
			for (const col of urlState.cols) next[col] = agg;
		}
		aggMenu = null;
		onUpdateState({ aggs: next });
	}

	function handleToggleMetricSort(metric: PerspectiveMetric) {
		if (urlState.sort === metric) {
			onUpdateState({ dir: urlState.dir === 'DESC' ? 'ASC' : 'DESC' });
		} else {
			onUpdateState({ sort: metric, dir: 'DESC' });
		}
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
		const idx = urlState.cols.indexOf(colId);
		const cell = idx >= 0 ? event.data.cells[idx] : undefined;
		const cellEl = (event.event?.target as HTMLElement | null)?.closest<HTMLElement>('.ag-cell') ?? null;
		return cell && cellEl ? { row: event.data, metric: colId, cell, cellEl } : null;
	}

	function toTooltipState(ctx: NonNullable<ReturnType<typeof cellContext>>, pinned: boolean): TooltipState {
		return {
			row: ctx.row,
			metric: ctx.metric,
			aggregator: aggregatorFor(urlState, ctx.metric),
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
		return buildContentMetricsColumnDefs({
			urlState: shown,
			onOpenDetails,
			onDrillDown,
		});
	}

	const gridOptions: GridOptions<ContentMetricsRow> = {
		columnDefs: currentColDefs(),
		defaultColDef: { resizable: true },
		rowHeight: 54,
		headerHeight: 52,
		suppressMultiSort: true,
		onSortChanged: (e) => {
			const next = sortFromColumnState(e.api.getColumnState());
			if (next && (next.sort !== urlState.sort || next.dir !== urlState.dir)) onUpdateState(next);
		},
		suppressMovableColumns: false,
		domLayout: 'normal',
		suppressNoRowsOverlay: true,
		suppressCellFocus: true,
		getRowId: (params) => params.data.content.id,
		onCellMouseOver: handleCellMouseOver,
		onCellMouseOut: handleCellMouseOut,
		onCellClicked: handleCellClicked,
		onBodyScroll: () => closeTooltip(),
		onFilterChanged: (e) => syncGridFilters(e.api, { ...urlState, shown: urlState.cols }, onUpdateState),
		...grid.options(),
	};

	const columnStateKey = $derived(
		JSON.stringify({ cols: shown.cols, aggs: shown.aggs, sort: shown.sort, dir: shown.dir, scope: shown.scope }),
	);

	$effect(() => {
		void columnStateKey;
		if (!grid.ready || !grid.api) return;
		const nextCols = currentColDefs();
		return grid.afterFrame((api) => {
			api.setGridOption('columnDefs', nextCols);
			api.refreshHeader();
			api.refreshCells({ force: true });
		});
	});

	$effect(() => {
		const { types, ranges, sort, dir } = urlState;
		void columnStateKey;
		if (!grid.ready || !grid.api) return;
		return grid.afterFrame((api) => {
			showGridFilters(api, types, ranges);
			const colId = sort === 'NAME' ? 'item' : sort;
			api.applyColumnState({ state: [{ colId, sort: dir === 'ASC' ? 'asc' : 'desc' }], defaultState: { sort: null } });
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

	{#if cardMode}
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
	{:else if cardMode}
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
		<div
			data-testid="perspectives-metrics-grid"
			class="activity-grid flex-1 min-h-0 transition-opacity {query.isPlaceholderData ? 'opacity-60' : ''}"
			style="--ag-row-height: 54px; --ag-header-height: 52px;"
			role="presentation"
			onclick={handleHeaderChip}
		>
			<AgGridSvelte5Component {gridOptions} rowData={rows} theme={LIBRARY_GRID_THEME} {modules} />
		</div>
	{/if}

	<div
		class="shrink-0 flex items-center justify-between gap-3 pl-4 pr-20 py-2 border-t border-border bg-background text-xs"
	>
		<div class="text-muted-foreground tabular-nums">
			{#if isSignedOutMine}
				0 items
			{:else if totalCount !== null}
				{totalCount} {totalCount === 1 ? 'item' : 'items'}
			{:else}
				{rows.length} {rows.length === 1 ? 'item' : 'items'}
			{/if}
		</div>
		<div class="flex items-center gap-2">
			<button
				type="button"
				disabled={!pageInfo?.hasPreviousPage || query.isPending || query.isPlaceholderData || isSignedOutMine}
				onclick={() =>
					pageInfo?.hasPreviousPage &&
					pageInfo.startCursor &&
					(cursorState = { after: null, before: pageInfo.startCursor })}
				class="rounded-md border border-input bg-background px-3 py-1 text-xs font-medium text-foreground hover:bg-accent disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
			>
				Previous
			</button>
			<button
				type="button"
				disabled={!pageInfo?.hasNextPage || query.isPending || query.isPlaceholderData || isSignedOutMine}
				onclick={() =>
					pageInfo?.hasNextPage && pageInfo.endCursor && (cursorState = { after: pageInfo.endCursor, before: null })}
				class="rounded-md border border-input bg-background px-3 py-1 text-xs font-medium text-foreground hover:bg-accent disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
			>
				Next
			</button>
		</div>
	</div>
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
		scope={urlState.scope}
		anchorRect={tooltip.anchorRect}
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
