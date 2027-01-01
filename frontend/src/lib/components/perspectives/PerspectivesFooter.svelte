<script lang="ts" generics="Row">
	import ColumnPickerDialog from '#lib/components/ColumnPickerDialog.svelte';
	import ExportMenu from '#lib/components/ExportMenu.svelte';
	import PrintListView from '#lib/components/PrintListView.svelte';
	import PrintOptionsDialog from '#lib/components/PrintOptionsDialog.svelte';
	import SortPickerDialog from '#lib/components/SortPickerDialog.svelte';
	import TableFooter from '#lib/components/TableFooter.svelte';
	import { createLibraryExport } from '#lib/components/library/libraryExport.svelte.js';
	import type { ExportGridApi } from '#lib/utils/exportGrid.js';
	import type { ExportMode } from '#lib/utils/exportTable.js';
	import type { GridHandle } from '#lib/utils/gridHandle.svelte.js';
	import { getMetricDefinition } from '#lib/utils/perspectivesMetrics/registry.js';
	import { aggregatorFor, type PerspectivesUrlState } from '#lib/utils/perspectivesMetrics/urlState.js';
	import type { createPaging } from './paging.svelte.js';
	import { exportPerspectives } from './tableExport.js';
	import { breakoutMetrics, sortList, sortPatch } from './tableState.js';

	let {
		urlState,
		onUpdateState,
		grid,
		paging,
		total,
		shownCount,
		cardMode,
		loading,
		onColumns,
		columnChoices = [],
		columnsOpen = $bindable(false),
		exporting = $bindable(false),
	}: {
		urlState: PerspectivesUrlState;
		onUpdateState: (patch: Partial<PerspectivesUrlState>) => void;
		grid: GridHandle<Row>;
		paging: ReturnType<typeof createPaging>;
		total: number | null;
		/** Rows on screen after any client-side filter. */
		shownCount: number;
		cardMode: boolean;
		loading: boolean;
		onColumns?: () => void;
		/** Columns the reader may hide with the built-in chooser (breakout). */
		columnChoices?: { colId: string; label: string }[];
		columnsOpen?: boolean;
		/** True while "print as seen" needs the grid kept on screen. */
		exporting?: boolean;
	} = $props();

	const rollup = $derived(urlState.tab === 'content');
	/** File-name slug for the CSV export. */
	const name = $derived(rollup ? 'ratings-rollup' : 'rating-breakout');
	/** Readable default title for the print dialog. */
	const printTitle = $derived(rollup ? 'Ratings Rollup by Item' : 'Every Rating Breakout');
	const aggs = () => (rollup ? Object.fromEntries(urlState.cols.map((m) => [m, aggregatorFor(urlState, m)])) : {});

	const exporter = createLibraryExport({
		grid: grid as never,
		normalDomLayout: () => 'normal',
		// Drilled into one item the grid drops its name column; the file still names the item.
		read: (api: ExportGridApi, mode: ExportMode) =>
			exportPerspectives(
				api,
				mode,
				aggs(),
				!rollup && urlState.contentId ? [{ colId: 'content', header: 'Content' }] : [],
			),
		fileName: (now) => `perspectize-${name}-${now.toISOString().slice(0, 10)}.csv`,
	});
	$effect(() => {
		exporting = exporter.printingAsSeen;
	});

	let sortOpen = $state(false);
	const sorts = $derived(sortList(urlState));
	const sortColumns = $derived.by(() => {
		const metrics = (rollup ? urlState.cols : breakoutMetrics(urlState.cols)).map((m) => ({
			colId: m as string,
			label: getMetricDefinition(m)?.label ?? m,
		}));
		const dates =
			urlState.mode === 'all' || !rollup
				? [
						{ colId: 'UPDATED_AT', label: 'Updated' },
						...(urlState.mode === 'all' ? [{ colId: 'CREATED_AT', label: 'Date added' }] : []),
					]
				: [];
		const own = rollup
			? [{ colId: 'item', label: 'Title' }]
			: urlState.mode === 'loaded'
				? [
						{ colId: 'content', label: 'Content' },
						{ colId: 'owner', label: 'Owner' },
					]
				: [];
		return [...own, ...metrics, ...dates] as never;
	});

	const pageCount = $derived(Math.ceil((total ?? 0) / urlState.size));
	const committed = $derived(Object.fromEntries(columnChoices.map((c) => [c.colId, !urlState.hide.includes(c.colId)])));
</script>

<TableFooter
	total={total ?? shownCount}
	mode={cardMode ? 'all' : urlState.mode}
	loadedCount={shownCount}
	onMode={cardMode ? undefined : (mode) => onUpdateState({ mode, then: [] })}
	{onColumns}
	onEditSorts={() => (sortOpen = true)}
	onClearSorts={() => onUpdateState(sortPatch(urlState, []))}
	hasSort={sorts.length > 0}
	pageSize={urlState.size}
	onPageSize={(size) => onUpdateState({ size })}
	pageNum={paging.pageNum}
	{pageCount}
	onPrev={paging.prev}
	onNext={paging.next}
>
	{#snippet exports()}
		{#if !cardMode}
			<ExportMenu
				disabled={!grid.ready || loading || shownCount === 0}
				onDownloadCsv={exporter.downloadCsv}
				onCopy={exporter.copy}
				onPrintAsSeen={exporter.printAsSeen}
				onPrintAsList={() => (exporter.printOptionsOpen = true)}
			/>
		{/if}
	{/snippet}
</TableFooter>

{#if sortOpen}
	<SortPickerDialog
		bind:open={sortOpen}
		{sorts}
		columns={sortColumns}
		max={urlState.mode === 'loaded' && !cardMode ? undefined : 1}
		onApply={(next) => onUpdateState(sortPatch(urlState, next))}
	/>
{/if}
{#if columnsOpen && columnChoices.length > 0}
	<ColumnPickerDialog
		bind:open={columnsOpen}
		groups={[{ legend: 'Columns', columns: columnChoices }]}
		{committed}
		defaults={Object.fromEntries(columnChoices.map((c) => [c.colId, true]))}
		customLayout={urlState.hide.length > 0}
		onCommit={({ layout }) => {
			if (layout === undefined) return;
			onUpdateState({ hide: columnChoices.filter((c) => layout && !layout[c.colId]).map((c) => c.colId) });
		}}
	/>
{/if}
{#if exporter.printOptionsOpen}
	<PrintOptionsDialog bind:open={exporter.printOptionsOpen} onPrint={exporter.printAsList} defaultTitle={printTitle} />
{/if}
{#if exporter.printList}
	<PrintListView
		table={exporter.printList.table}
		title={exporter.printList.title}
		spacing={exporter.printList.spacing}
	/>
{/if}
