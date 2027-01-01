<script lang="ts">
	import AgGridSvelte5Component from 'ag-grid-svelte5';
	import { ClientSideRowModelModule } from '@ag-grid-community/client-side-row-model';
	import type { ColDef, GridOptions, SortChangedEvent } from '@ag-grid-community/core';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import ArrowUpDownIcon from '@lucide/svelte/icons/arrow-up-down';
	import XIcon from '@lucide/svelte/icons/x';
	import { usePerspectivesPage } from '#lib/queries/metrics/usePerspectivesPage.js';
	import type { PerspectivesPageRow } from '#lib/queries/metrics/index.js';
	import { formatDateCompact, formatDateTime } from '#lib/utils/formatting.js';
	import { headerMinWidth } from '#lib/utils/grid-header-width.js';
	import { LIBRARY_GRID_THEME } from '#lib/utils/grid-theme.js';
	import { createGridHandle } from '#lib/utils/gridHandle.svelte.js';
	import { useCardMode } from '#lib/utils/responsive.svelte.js';
	import {
		DEFAULT_METRIC_COLUMNS,
		displayToStorageBound,
		getMetricDefinition,
		isNonFeelingMetric,
		type PerspectiveMetric,
		type PerspectiveScope,
	} from '#lib/utils/perspectivesMetrics/registry.js';
	import { rowValueRanges, type PerspectivesUrlState } from '#lib/utils/perspectivesMetrics/urlState.js';
	import PerspectivesListCards from './PerspectivesListCards.svelte';
	import {
		createFeelingsCellRenderer,
		createOwnerCellRenderer,
		createPerspectiveContentRenderer,
		createRawMetricCellRenderer,
		createReviewCellRenderer,
	} from './perspectiveRowRenderers.js';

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

	const PAGE_SIZE = 25;
	const cardModeQuery = useCardMode();
	const cardMode = $derived(cardModeQuery.current);
	const grid = createGridHandle<PerspectivesPageRow>();
	const modules = [ClientSideRowModelModule];
	const theme = LIBRARY_GRID_THEME.withParams({ rowHeight: 54, headerHeight: 36 });

	// Cursor pagination state; resets whenever filters, sort, or scope change.
	let cursorState = $state<{ after?: string | null; before?: string | null }>({});

	const queryResetKey = $derived(
		JSON.stringify({
			effectiveScope,
			contentId: urlState.contentId,
			types: urlState.types,
			q: urlState.q,
			ranges: urlState.ranges,
			pSort: urlState.pSort,
			pDir: urlState.pDir,
		}),
	);

	let lastResetKey = '';
	$effect(() => {
		const key = queryResetKey;
		if (lastResetKey && lastResetKey !== key) {
			cursorState = {};
		}
		lastResetKey = key;
	});

	const requestedExtras = $derived(
		urlState.cols.filter((m): m is PerspectiveMetric => getMetricDefinition(m)?.kind === 'OPTIONAL'),
	);

	const ranges = $derived(rowValueRanges(urlState));
	const metricRanges = $derived(
		ranges.length > 0
			? ranges.map((r) => ({
					metric: { metric: r.metric },
					...(r.min !== undefined ? { min: displayToStorageBound('AVG', r.min) } : {}),
					...(r.max !== undefined ? { max: displayToStorageBound('AVG', r.max) } : {}),
				}))
			: undefined,
	);

	const isMetricSort = $derived(isNonFeelingMetric(urlState.pSort));

	const query = usePerspectivesPage(() => ({
		...(cursorState.before
			? { last: PAGE_SIZE, before: cursorState.before }
			: { first: PAGE_SIZE, after: cursorState.after ?? undefined }),
		sortBy: isMetricSort ? 'UPDATED_AT' : urlState.pSort === 'CREATED_AT' ? 'CREATED_AT' : 'UPDATED_AT',
		sortOrder: isMetricSort ? 'DESC' : urlState.pDir,
		metricSort: isMetricSort
			? { metric: { metric: urlState.pSort as PerspectiveMetric }, order: urlState.pDir }
			: undefined,
		extraMetrics: requestedExtras.map((metric) => ({ metric })),
		includeTotalCount: true,
		filter: {
			scope: effectiveScope,
			contentID: urlState.contentId ?? undefined,
			contentTypes: urlState.types.length > 0 ? urlState.types : undefined,
			search: urlState.q || undefined,
			metricRanges,
		},
	}));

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
	const pageInfo = $derived(query.data?.perspectives.pageInfo);
	const totalCount = $derived(query.data?.perspectives.totalCount ?? null);
	const hasActiveFilters = $derived(urlState.q !== '' || urlState.types.length > 0 || ranges.length > 0);

	const metricSortOptions = $derived<{ value: string; label: string }[]>([
		{ value: 'UPDATED_AT', label: 'Updated' },
		...DEFAULT_METRIC_COLUMNS.map((m) => ({ value: m, label: getMetricDefinition(m)?.label ?? m })),
		...extraMetrics.map((m) => ({ value: m, label: getMetricDefinition(m)?.label ?? m })),
	]);

	function buildColumnDefs(optionals: readonly PerspectiveMetric[]): ColDef<PerspectivesPageRow>[] {
		const metricCol = (metric: PerspectiveMetric, extraIndex?: number): ColDef<PerspectivesPageRow> => {
			const label = getMetricDefinition(metric)?.label ?? metric;
			return {
				colId: metric,
				headerName: label,
				sortable: true,
				sortingOrder: ['desc', 'asc'],
				type: 'rightAligned',
				minWidth: headerMinWidth(label, { filter: false, sortable: true }),
				flex: 0.7,
				cellRenderer: createRawMetricCellRenderer(metric, extraIndex),
			};
		};

		return [
			{
				colId: 'content',
				headerName: 'Content',
				sortable: false,
				cellStyle: { padding: 0 },
				minWidth: 220,
				flex: 2,
				cellRenderer: createPerspectiveContentRenderer(onOpenDetails),
			},
			{
				colId: 'owner',
				headerName: 'Owner',
				sortable: false,
				minWidth: 115,
				flex: 0.9,
				cellRenderer: createOwnerCellRenderer(() => currentUserId),
			},
			{
				colId: 'review',
				headerName: 'Perspective',
				sortable: false,
				minWidth: 210,
				flex: 2.3,
				cellRenderer: createReviewCellRenderer(),
			},
			...DEFAULT_METRIC_COLUMNS.map((m) => metricCol(m)),
			...optionals.map((m, idx) => metricCol(m, idx)),
			{
				colId: 'feelings',
				headerName: 'Feelings',
				sortable: false,
				minWidth: 96,
				flex: 0.8,
				cellRenderer: createFeelingsCellRenderer(),
			},
			{
				colId: 'UPDATED_AT',
				headerName: 'Updated',
				sortable: true,
				sortingOrder: ['desc', 'asc'],
				minWidth: headerMinWidth('Updated', { filter: false, sortable: true }),
				flex: 0.8,
				valueGetter: (p) => (p.data ? formatDateCompact(p.data.updatedAt) : ''),
				tooltipValueGetter: (p) => (p.data ? formatDateTime(p.data.updatedAt) : ''),
			},
		];
	}

	const gridOptions: GridOptions<PerspectivesPageRow> = {
		columnDefs: buildColumnDefs([]),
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
			const sorted = event.api.getColumnState().find((c) => c.sort);
			if (!sorted || !sorted.colId) return;
			const nextDir = sorted.sort === 'asc' ? 'ASC' : 'DESC';
			if (sorted.colId === urlState.pSort && nextDir === urlState.pDir) return;
			onUpdateState({ pSort: sorted.colId, pDir: nextDir });
		},
		...grid.options(),
	};

	// Rebuild columns when optional dimensions change, and sync sort indicators to URL state.
	$effect(() => {
		if (!grid.ready || !grid.api) return;
		const defs = buildColumnDefs(extraMetrics);
		const sortCol = urlState.pSort;
		const sortDir = urlState.pDir === 'ASC' ? 'asc' : 'desc';
		return grid.afterFrame((api) => {
			api.setGridOption('columnDefs', defs);
			api.applyColumnState({
				state: [{ colId: sortCol, sort: sortDir }],
				defaultState: { sort: null },
			});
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

	function handleNextPage() {
		if (pageInfo?.hasNextPage && pageInfo.endCursor) {
			cursorState = { after: pageInfo.endCursor };
		}
	}

	function handlePrevPage() {
		if (pageInfo?.hasPreviousPage && pageInfo.startCursor) {
			cursorState = { before: pageInfo.startCursor };
		}
	}
</script>

<div class="flex flex-col h-full gap-0">
	<!-- Drill-down banner when filtered to a single content item -->
	{#if urlState.contentId}
		<div
			class="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-muted/60 border-b border-border text-xs sm:text-sm"
		>
			<div class="flex flex-wrap items-center gap-2 min-w-0">
				<button
					type="button"
					onclick={onBackToContent}
					class="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-input bg-background text-foreground hover:bg-accent font-medium"
				>
					<ArrowLeftIcon class="size-3.5" />
					<span>Back to By content</span>
				</button>
				<span class="text-muted-foreground truncate">
					Showing {effectiveScope === 'MINE' ? 'your' : 'public'} perspectives on
					<span class="font-medium text-foreground">{urlState.contentName ?? 'selected item'}</span>
				</span>
			</div>
			<button
				type="button"
				onclick={() => onUpdateState({ contentId: null, contentName: null })}
				class="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs text-muted-foreground hover:text-foreground hover:bg-accent"
			>
				<XIcon class="size-3.5" />
				<span>Clear filter</span>
			</button>
		</div>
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
								Back to By content
							</button>
						</div>
					{:else}
						<p class="text-sm text-muted-foreground">No public perspectives on this item yet.</p>
						<button
							type="button"
							onclick={onBackToContent}
							class="px-3 py-1.5 text-sm font-medium border border-input rounded-md bg-background hover:bg-accent"
						>
							Back to By content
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
	{:else if cardMode}
		<div class="flex-1 min-h-0 overflow-y-auto" aria-busy={query.isPlaceholderData}>
			<PerspectivesListCards {rows} {currentUserId} {extraMetrics} {onOpenDetails} {onOpenPerspective} />
		</div>
	{:else}
		<div
			bind:this={gridContainer}
			data-testid="perspectives-grid-container"
			class="activity-grid flex-1 min-h-0 transition-opacity {query.isPlaceholderData ? 'opacity-60' : ''}"
			aria-busy={query.isPlaceholderData}
			style="--ag-row-height: 54px; --ag-header-height: 36px;"
		>
			<AgGridSvelte5Component {gridOptions} rowData={rows} {theme} {modules} />
		</div>
	{/if}

	<!-- Bottom pagination bar -->
	<div
		class="shrink-0 flex items-center justify-between gap-2 pl-3 pr-20 md:pl-4 md:pr-20 py-1.5 border-t border-border text-xs md:text-sm"
	>
		<div class="text-muted-foreground whitespace-nowrap">
			{#if totalCount !== null}
				{totalCount} {totalCount === 1 ? 'perspective' : 'perspectives'}
			{:else}
				{rows.length} shown
			{/if}
		</div>
		<div class="flex items-center gap-2">
			<button
				type="button"
				onclick={handlePrevPage}
				disabled={query.isPlaceholderData || !pageInfo?.hasPreviousPage || !pageInfo?.startCursor}
				class="px-3 py-1 text-xs md:text-sm border border-input rounded-md bg-background hover:bg-accent disabled:opacity-50 disabled:cursor-not-allowed"
			>
				Previous
			</button>
			<button
				type="button"
				onclick={handleNextPage}
				disabled={query.isPlaceholderData || !pageInfo?.hasNextPage || !pageInfo?.endCursor}
				class="px-3 py-1 text-xs md:text-sm border border-input rounded-md bg-background hover:bg-accent disabled:opacity-50 disabled:cursor-not-allowed"
			>
				Next
			</button>
		</div>
	</div>
</div>
