<script lang="ts">
	import type { Snippet } from 'svelte';
	import ArrowUpDownIcon from '@lucide/svelte/icons/arrow-up-down';
	import ListXIcon from '@lucide/svelte/icons/list-x';
	import SlidersHorizontalIcon from '@lucide/svelte/icons/sliders-horizontal';
	import DataModeToggle from '#lib/components/DataModeToggle.svelte';
	import type { DataMode } from '#lib/utils/gridUrlState.js';

	let {
		total,
		mode,
		loadedCount,
		onMode,
		onColumns,
		columnsDisabled = false,
		onEditSorts,
		onClearSorts,
		hasSort,
		exports,
		pageSize,
		onPageSize,
		pageNum,
		pageCount,
		onPrev,
		onNext,
	}: {
		total: number | string;
		mode: DataMode;
		loadedCount: number;
		/** Without it the data mode is fixed and no switch is shown. */
		onMode?: (mode: DataMode) => void;
		/** Without it there is no Columns button. */
		onColumns?: () => void;
		columnsDisabled?: boolean;
		onEditSorts: () => void;
		onClearSorts: () => void;
		hasSort: boolean;
		exports?: Snippet;
		pageSize: number;
		onPageSize: (size: number) => void;
		pageNum: number;
		pageCount: number;
		onPrev: () => void;
		onNext: () => void;
	} = $props();

	const buttonClass =
		'inline-flex items-center gap-1.5 px-2 py-1 text-sm border border-input rounded-md bg-background hover:bg-accent disabled:opacity-50 disabled:cursor-not-allowed';
	const pageClass =
		'px-3 py-1 text-sm border border-input rounded-md bg-background hover:bg-accent disabled:opacity-50 disabled:cursor-not-allowed';
</script>

<div
	class="shrink-0 flex flex-col md:flex-row items-start md:items-center justify-between gap-2 md:gap-0 px-2 md:pl-4 md:pr-20 py-1 border-t border-border text-xs md:text-sm"
>
	<div class="flex flex-wrap items-center gap-2 md:gap-4">
		<div class="whitespace-nowrap text-muted-foreground">
			{total} total
		</div>
		{#if onMode}
			<DataModeToggle {mode} {loadedCount} onToggle={onMode} />
		{/if}
		{#if onColumns}
			<button
				type="button"
				aria-label="Choose columns"
				onclick={onColumns}
				disabled={columnsDisabled}
				class={buttonClass}
			>
				<SlidersHorizontalIcon class="size-4" />
				<span class="hidden md:inline">Columns</span>
			</button>
		{/if}
		<!-- Shown on mobile too: the sort picker doesn't depend on AG Grid. -->
		<button
			type="button"
			aria-label="Edit sorts"
			title="Or shift-click column headers to sort by multiple columns"
			onclick={onEditSorts}
			class={buttonClass}
		>
			<ArrowUpDownIcon class="size-4" />
			<span class="hidden md:inline">Edit sorts</span>
		</button>
		<button type="button" aria-label="Clear sorts" onclick={onClearSorts} disabled={!hasSort} class={buttonClass}>
			<ListXIcon class="size-4" />
			<span class="hidden md:inline">Clear sorts</span>
		</button>
		{@render exports?.()}
		{#if mode === 'all'}
			<div class="hidden md:flex items-center gap-2">
				<label for="pageSize" class="text-muted-foreground">Page size:</label>
				<select
					id="pageSize"
					value={pageSize}
					onchange={(e) => onPageSize(Number(e.currentTarget.value))}
					class="px-2 py-1 text-sm border border-input rounded-md bg-background"
				>
					<option value={10}>10</option>
					<option value={25}>25</option>
					<option value={50}>50</option>
				</select>
			</div>
		{/if}
	</div>

	{#if mode === 'all'}
		<div class="flex items-center gap-2">
			<button onclick={onPrev} disabled={pageNum <= 1} class={pageClass}>
				<span class="hidden sm:inline">Previous</span><span class="sm:hidden">&lt;</span>
			</button>
			<span class="text-muted-foreground">
				Page {pageNum} of {pageCount || 1}
			</span>
			<button onclick={onNext} disabled={pageNum >= pageCount} class={pageClass}>
				<span class="hidden sm:inline">Next</span><span class="sm:hidden">&gt;</span>
			</button>
		</div>
	{/if}
</div>
