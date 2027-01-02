<script lang="ts">
	import AgGridSvelte5Component from 'ag-grid-svelte5';
	import { ClientSideRowModelModule } from '@ag-grid-community/client-side-row-model';
	import type { GridOptions, SortChangedEvent } from '@ag-grid-community/core';
	import ArrowUpDownIcon from '@lucide/svelte/icons/arrow-up-down';
	import XIcon from '@lucide/svelte/icons/x';
	import { usePerspectivesPage } from '#lib/queries/metrics/usePerspectivesPage.js';
	import type { PerspectivesPageRow } from '#lib/queries/metrics/index.js';
	import { LIBRARY_GRID_THEME } from '#lib/utils/grid-theme.js';
	import { createGridHandle } from '#lib/utils/gridHandle.svelte.js';
	import { useCardMode } from '#lib/utils/responsive.svelte.js';
	import {
		DEFAULT_METRIC_COLUMNS,
		getMetricDefinition,
		type PerspectiveMetric,
		type PerspectiveScope,
	} from '#lib/utils/perspectivesMetrics/registry.js';
	import {
		breakoutTypes,
		rowValueRanges,
		typeFilters,
		type PerspectivesUrlState,
	} from '#lib/utils/perspectivesMetrics/urlState.js';
	import { buildBreakoutColumns } from './breakoutColumns.js';
	import {
		filterableMetrics,
		showGridFilters,
		showSorts,
		sortsFromColumnState,
		syncGridFilters,
	} from './gridFilters.js';
	import ColumnRelevanceCallout from '#lib/components/ColumnRelevanceCallout.svelte';
	import { showColumnRelevanceCallout } from '#lib/utils/grid-config.js';
	import { createPaging } from './paging.svelte.js';
	import PerspectivesFooter from './PerspectivesFooter.svelte';
	import { breakoutMetrics, buildPerspectivesArgs, sortList, sortPatch, withMode } from './tableState.js';
	import DrillDownBanner from './DrillDownBanner.svelte';
	import PerspectivesListCards from './PerspectivesListCards.svelte';

	let {
		urlState,
		effectiveScope,
		viewerId,
		currentUserId,
		onUpdateState,
		onBackToContent,
		onOpenDetails,
		onOpenPerspective,
	}: {
		urlState: PerspectivesUrlState;
		effectiveScope: PerspectiveScope;
		viewerId: string | null;
		currentUserId: number | null;
		onUpdateState: (patch: Partial<PerspectivesUrlState>) => void;
		onBackToContent: () => void;
		onOpenDetails: (contentId: string) => void;
		onOpenPerspective: (row: PerspectivesPageRow) => void;
	} = $props();

	const cardModeQuery = useCardMode();
	const cardMode = $derived(cardModeQuery.current);
	const grid = createGridHandle<PerspectivesPageRow>();
	const modules = [ClientSideRowModelModule];
	const theme = LIBRARY_GRID_THEME.withParams({ rowHeight: 54, headerHeight: 36 });

	const paging = createPaging();
	let shownCount = $state(0);
	let exporting = $state(false);
	let columnsOpen = $state(false);
	// Card mode has no grid to sort or filter with, so the server does both there.
	const requestState = $derived(cardMode ? { ...urlState, mode: 'all' as const, then: [] } : urlState);
	const loaded = $derived(requestState.mode === 'loaded');

	// Any change to what is asked for starts again at page 1.
	const criteria = $derived(JSON.stringify(buildPerspectivesArgs(requestState, effectiveScope, { after: null })));
	let lastCriteria = '';
	$effect(() => {
		if (lastCriteria !== '' && criteria !== lastCriteria) paging.reset();
		lastCriteria = criteria;
	});

	const requestedExtras = $derived(
		urlState.cols.filter((m): m is PerspectiveMetric => getMetricDefinition(m)?.kind === 'OPTIONAL'),
	);
	const ranges = $derived(rowValueRanges(urlState));
	const query = usePerspectivesPage(() => buildPerspectivesArgs(requestState, effectiveScope, { after: paging.after }));
	$effect(() => paging.record(query.data?.perspectives.pageInfo, query.isPlaceholderData));

	function removeRange(metric: PerspectiveMetric) {
		onUpdateState({ ranges: urlState.ranges.filter((r) => r.metric !== metric) });
	}

	function rangeLabel({ metric, min, max }: (typeof ranges)[number]): string {
		const label = getMetricDefinition(metric)?.label ?? metric;
		if (min !== undefined && max !== undefined) return `${label}: ${min}–${max}`;
		return min !== undefined ? `${label} ≥ ${min}` : `${label} ≤ ${max}`;
	}

	// The extra columns on screen: they follow the rows, which lag the URL while a page loads.
	let extraMetrics = $state.raw<PerspectiveMetric[]>([]);
	$effect.pre(() => {
		if (!query.isPlaceholderData) extraMetrics = requestedExtras;
	});

	const rows = $derived(query.data?.perspectives.items ?? []);
	const totalCount = $derived(query.data?.perspectives.totalCount ?? null);
	const hasActiveFilters = $derived(urlState.q !== '' || breakoutTypes(urlState) !== undefined || ranges.length > 0);

	const metricSortOptions = $derived<{ value: string; label: string }[]>([
		{ value: 'UPDATED_AT', label: 'Updated' },
		...DEFAULT_METRIC_COLUMNS.map((m) => ({ value: m, label: getMetricDefinition(m)?.label ?? m })),
		...extraMetrics.map((m) => ({ value: m, label: getMetricDefinition(m)?.label ?? m })),
	]);

	function breakoutColumns(optionals: readonly PerspectiveMetric[]) {
		const defs = buildBreakoutColumns({
			optionals,
			aggs: urlState.aggs,
			drilledIn: urlState.contentId !== null,
			onOpenDetails,
			viewerUserId: () => currentUserId,
		});
		return withMode(defs, loaded).map((def) => ({ ...def, hide: def.hide || urlState.hide.includes(def.colId ?? '') }));
	}

	const gridOptions: GridOptions<PerspectivesPageRow> = {
		columnDefs: breakoutColumns([]),
		pagination: false,
		rowHeight: 54,
		headerHeight: 36,
		suppressMultiSort: true,
		suppressCellFocus: true,
		suppressNoRowsOverlay: true,
		rowClass: 'cursor-pointer',
		defaultColDef: {
			resizable: true,
		},
		getRowId: (p) => p.data.id,
		postSortRows: () => {},
		// The Item cell has its own click (details), so the row opens from the other cells.
		onCellClicked: (event) => {
			if (event.data && !(event.colDef.colId === 'content' && event.data.content)) onOpenPerspective(event.data);
		},
		onSortChanged: (event: SortChangedEvent) => {
			// Sorts the page applies itself also raise this, and would write over the URL.
			if (event.source !== 'uiColumnSorted') return;
			const next = sortsFromColumnState(event.api.getColumnState());
			if (JSON.stringify(next) !== JSON.stringify(sortList(urlState))) onUpdateState(sortPatch(urlState, next));
		},
		onModelUpdated: (e) => (shownCount = e.api.getDisplayedRowCount()),
		onFilterChanged: (e) => {
			const types = urlState.contentId ? null : urlState.types;
			const shown = filterableMetrics([...DEFAULT_METRIC_COLUMNS, ...extraMetrics], urlState.aggs);
			shownCount = e.api.getDisplayedRowCount();
			syncGridFilters(e.api, { types, ranges: urlState.ranges, shown }, onUpdateState);
		},
		...grid.options(),
	};

	$effect(() => {
		const types = breakoutTypes(urlState) ?? [];
		const shownRanges = ranges;
		const keepOthers = loaded;
		void extraMetrics;
		if (!grid.ready || !grid.api) return;
		return grid.afterFrame((api) => showGridFilters(api, types, shownRanges, keepOthers));
	});

	// Rebuild columns when optional dimensions change, and sync sort indicators to URL state.
	$effect(() => {
		if (!grid.ready || !grid.api) return;
		const defs = breakoutColumns(extraMetrics);
		const sorts = sortList(urlState);
		const multi = loaded;
		return grid.afterFrame((api) => {
			api.setGridOption('suppressMultiSort', !multi);
			api.setGridOption('columnDefs', defs);
			showSorts(api, sorts);
			api.sizeColumnsToFit();
		});
	});

	// Refresh owner column when viewer identity resolves so the "you" pill updates.
	$effect(() => {
		void currentUserId;
		if (!grid.ready || !grid.api) return;
		return grid.afterFrame((api) => api.refreshCells({ columns: ['owner'], force: true }));
	});

	let gridContainer = $state<HTMLDivElement | null>(null);
	$effect(() => {
		if (!gridContainer || !grid.api || !grid.ready) return;
		const api = grid.api;
		const observer = new ResizeObserver(() => {
			if (!api.isDestroyed()) api.sizeColumnsToFit();
		});
		observer.observe(gridContainer);
		return () => observer.disconnect();
	});

	const columnChoices = $derived([
		...['owner', 'review'].map((colId) => ({ colId, label: colId === 'owner' ? 'Owner' : 'Perspective' })),
		{ colId: 'type', label: 'Type' },
		...breakoutMetrics(extraMetrics).map((m) => ({ colId: m as string, label: getMetricDefinition(m)?.label ?? m })),
		{ colId: 'feelings', label: 'Feelings' },
		{ colId: 'UPDATED_AT', label: 'Updated' },
	]);
</script>

<div class="flex flex-col h-full gap-0">
	{#if urlState.contentId}
		<DrillDownBanner
			contentId={urlState.contentId}
			contentName={urlState.contentName}
			mine={effectiveScope === 'MINE'}
			onBack={onBackToContent}
			onClear={() => onUpdateState({ contentId: null, contentName: null })}
			{onOpenDetails}
		/>
	{/if}

	{#if !cardMode && !urlState.contentId && showColumnRelevanceCallout(typeFilters(urlState.types).type)}
		<ColumnRelevanceCallout
			disabled={!grid.ready}
			onPickType={() => grid.api?.showColumnFilter('type')}
			onChooseColumns={() => (columnsOpen = true)}
		/>
	{/if}

	{#if ranges.length > 0}
		<div class="shrink-0 flex flex-wrap items-center gap-1.5 px-3 py-2 border-b border-border bg-muted/20 text-xs">
			{#each ranges as range (range.metric)}
				<button
					type="button"
					onclick={() => removeRange(range.metric)}
					class="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-0.5 text-foreground hover:bg-accent tabular-nums cursor-pointer"
				>
					<span>{rangeLabel(range)}</span>
					<XIcon class="size-3 text-muted-foreground" aria-hidden="true" />
				</button>
			{/each}
		</div>
	{/if}

	<!-- Mobile sort bar -->
	{#if cardMode}
		<div class="shrink-0 flex items-center justify-between gap-2 px-3 py-2 border-b border-border bg-muted/30">
			<label for="perspectives-mobile-sort" class="text-xs font-medium text-muted-foreground">Sort by</label>
			<div class="flex items-center gap-1.5">
				<select
					id="perspectives-mobile-sort"
					value={urlState.pSort}
					onchange={(e) => onUpdateState({ pSort: e.currentTarget.value })}
					class="px-2 py-1 text-xs border border-input rounded-md bg-background text-foreground"
				>
					{#each metricSortOptions as opt (opt.value)}
						<option value={opt.value}>{opt.label}</option>
					{/each}
				</select>
				<button
					type="button"
					onclick={() => onUpdateState({ pDir: urlState.pDir === 'DESC' ? 'ASC' : 'DESC' })}
					class="inline-flex items-center gap-1 px-2 py-1 text-xs border border-input rounded-md bg-background text-foreground hover:bg-accent"
					aria-label="Toggle sort direction ({urlState.pDir === 'DESC' ? 'Descending' : 'Ascending'})"
				>
					<ArrowUpDownIcon class="size-3.5" />
					<span>{urlState.pDir === 'DESC' ? 'Desc' : 'Asc'}</span>
				</button>
			</div>
		</div>
	{/if}

	<!-- Main body: loading, error, empty, cards, or AG Grid -->
	{#if query.isPending}
		<div class="flex-1 min-h-0 overflow-hidden p-3 flex flex-col gap-2.5" aria-label="Loading perspectives">
			{#each Array(6) as _, i (i)}
				<div class="h-14 w-full rounded-md bg-muted animate-pulse"></div>
			{/each}
		</div>
	{:else if query.isError}
		<div class="flex-1 min-h-0 flex items-center justify-center p-6">
			<div class="text-center">
				<p class="text-sm text-muted-foreground mb-3">Failed to load perspectives. Please try again.</p>
				<button
					type="button"
					onclick={() => query.refetch()}
					class="px-4 py-2 text-sm font-medium border border-input rounded-md bg-background hover:bg-accent"
				>
					Retry
				</button>
			</div>
		</div>
	{:else if rows.length === 0}
		<div class="flex-1 min-h-0 flex items-center justify-center p-6">
			<div class="text-center max-w-md space-y-3">
				{#if urlState.contentId}
					{#if effectiveScope === 'MINE' && viewerId !== null}
						<p class="text-sm text-muted-foreground">You haven't added a perspective on this item yet.</p>
						<div class="flex flex-wrap items-center justify-center gap-2">
							<button
								type="button"
								onclick={() => onUpdateState({ pScope: 'PUBLIC' })}
								class="px-3 py-1.5 text-sm font-medium rounded-md bg-primary text-primary-foreground hover:bg-primary/90"
							>
								Show public perspectives
							</button>
							<button
								type="button"
								onclick={onBackToContent}
								class="px-3 py-1.5 text-sm font-medium border border-input rounded-md bg-background hover:bg-accent"
							>
								Back to Ratings Rollup by Item
							</button>
						</div>
					{:else}
						<p class="text-sm text-muted-foreground">No public perspectives on this item yet.</p>
						<button
							type="button"
							onclick={onBackToContent}
							class="px-3 py-1.5 text-sm font-medium border border-input rounded-md bg-background hover:bg-accent"
						>
							Back to Ratings Rollup by Item
						</button>
					{/if}
				{:else if hasActiveFilters}
					<p class="text-sm text-muted-foreground">No perspectives match your current filters.</p>
					<button
						type="button"
						onclick={() => onUpdateState({ q: '', types: [], ranges: [] })}
						class="px-3 py-1.5 text-sm font-medium border border-input rounded-md bg-background hover:bg-accent"
					>
						Clear filters
					</button>
				{:else if effectiveScope === 'MINE'}
					<p class="text-sm text-muted-foreground">
						{viewerId === null
							? 'Sign in to see your own perspectives, or browse public ones.'
							: "You haven't written any perspectives yet."}
					</p>
					<button
						type="button"
						onclick={() => onUpdateState({ pScope: 'PUBLIC' })}
						class="px-3 py-1.5 text-sm font-medium border border-input rounded-md bg-background hover:bg-accent"
					>
						Show public perspectives
					</button>
				{:else}
					<p class="text-sm text-muted-foreground">No public perspectives yet.</p>
				{/if}
			</div>
		</div>
	{:else if cardMode && !exporting}
		<div class="flex-1 min-h-0 overflow-y-auto" aria-busy={query.isPlaceholderData}>
			<PerspectivesListCards {rows} {currentUserId} {extraMetrics} {onOpenDetails} {onOpenPerspective} />
		</div>
	{:else}
		{#if loaded && shownCount === 0}
			<p class="shrink-0 px-4 py-2 text-sm text-muted-foreground">No loaded rows match the column filters.</p>
		{/if}
		<div
			bind:this={gridContainer}
			data-testid="perspectives-grid-container"
			class="activity-grid perspectives-grid flex-1 min-h-0 transition-opacity {query.isPlaceholderData
				? 'opacity-60'
				: ''}"
			aria-busy={query.isPlaceholderData}
			style="--ag-row-height: 54px; --ag-header-height: 36px;"
		>
			<AgGridSvelte5Component {gridOptions} rowData={rows} {theme} {modules} />
		</div>
	{/if}

	<PerspectivesFooter
		{urlState}
		{onUpdateState}
		{grid}
		{paging}
		total={totalCount}
		shownCount={cardMode ? rows.length : shownCount}
		{cardMode}
		loading={query.isPending || query.isPlaceholderData}
		onColumns={cardMode ? undefined : () => (columnsOpen = true)}
		{columnChoices}
		bind:columnsOpen
		bind:exporting
	/>
</div>
