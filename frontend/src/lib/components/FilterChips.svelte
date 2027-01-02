<script lang="ts">
	import XIcon from '@lucide/svelte/icons/x';
	import ListXIcon from '@lucide/svelte/icons/list-x';
	import type { GridApi } from '@ag-grid-community/core';
	import { formatDurationSeconds, formatBoxOffice } from '#lib/utils/formatting.js';
	import { liveGridApi, setFilterValueLabel } from '#lib/utils/grid-config.js';
	import { COLUMN_LABELS } from '#lib/utils/libraryColumns/index.js';

	interface FilterChip {
		colId: string;
		label: string;
		value: string;
	}

	let {
		gridApi,
		filterModel,
		onRemove,
		onClearAll,
		onClearAllButType,
	}: {
		gridApi: GridApi | null;
		filterModel: Record<string, any>;
		/** Used when no grid is mounted (mobile card mode): the caller edits URL filters directly. */
		onRemove?: (colId: string) => void;
		onClearAll?: () => void;
		/** URL-path twin of "Clear all but type", used when the grid cannot clear the person filter. */
		onClearAllButType?: () => void;
	} = $props();

	const TEXT_OPERATORS: Record<string, string> = {
		contains: 'contains',
		notContains: 'excludes',
		equals: 'is',
		notEqual: 'is not',
		startsWith: 'starts with',
		endsWith: 'ends with',
		blank: 'is blank',
		notBlank: 'is not blank',
	};

	const NUMBER_OPERATORS: Record<string, string> = {
		equals: '=',
		notEqual: '\u2260',
		greaterThan: '>',
		greaterThanOrEqual: '\u2265',
		lessThan: '<',
		lessThanOrEqual: '\u2264',
		inRange: '',
		blank: 'is blank',
		notBlank: 'is not blank',
	};

	function formatShortDate(d: string): string {
		if (!d) return '';
		// A bare YYYY-MM-DD parses as UTC midnight, which displays as the previous day west of UTC.
		const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
		const date = day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])) : new Date(d);
		if (isNaN(date.getTime())) return d;
		return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
	}

	function formatNumberValue(value: number, colId?: string): string {
		switch (colId) {
			case 'duration':
				// YouTube videos store length in seconds — display as m:ss
				return formatDurationSeconds(value);
			case 'boxOffice':
				return formatBoxOffice(value);
			default:
				return String(value);
		}
	}

	function formatSingleCondition(filter: any, colId?: string): string {
		const ft = filter.filterType;

		if (ft === 'text') {
			if (filter.type === 'blank') return 'is blank';
			if (filter.type === 'notBlank') return 'is not blank';
			const op = TEXT_OPERATORS[filter.type] ?? filter.type;
			return `${op} "${filter.filter}"`;
		}

		if (ft === 'number') {
			if (filter.type === 'blank') return 'is blank';
			if (filter.type === 'notBlank') return 'is not blank';
			if (filter.type === 'inRange')
				return `${formatNumberValue(filter.filter, colId)} \u2013 ${formatNumberValue(filter.filterTo, colId)}`;
			const op = NUMBER_OPERATORS[filter.type] ?? filter.type;
			return `${op} ${formatNumberValue(filter.filter, colId)}`;
		}

		if (ft === 'date') {
			if (filter.type === 'blank') return 'is blank';
			if (filter.type === 'notBlank') return 'is not blank';
			if (filter.type === 'equals') return formatShortDate(filter.dateFrom);
			if (filter.type === 'greaterThan') return `after ${formatShortDate(filter.dateFrom)}`;
			if (filter.type === 'lessThan') return `before ${formatShortDate(filter.dateFrom)}`;
			if (filter.type === 'notEqual') return `\u2260 ${formatShortDate(filter.dateFrom)}`;
			if (filter.type === 'inRange')
				return `${formatShortDate(filter.dateFrom)} \u2013 ${formatShortDate(filter.dateTo)}`;
			return formatShortDate(filter.dateFrom);
		}

		return String(filter.filter ?? '');
	}

	function formatFilterValue(filter: any, colId?: string): string {
		if (filter.filterType === 'set') {
			return (filter.values ?? []).map((v: string) => setFilterValueLabel(colId ?? '', v)).join(' or ');
		}
		if (filter.operator && filter.conditions) {
			const parts = filter.conditions.map((c: any) => formatSingleCondition(c, colId));
			return parts.join(` ${filter.operator.toLowerCase()} `);
		}
		if (filter.operator && filter.condition1) {
			const parts = [filter.condition1, filter.condition2]
				.filter(Boolean)
				.map((c: any) => formatSingleCondition(c, colId));
			return parts.join(` ${filter.operator.toLowerCase()} `);
		}
		return formatSingleCondition(filter, colId);
	}

	const chips: FilterChip[] = $derived(
		Object.entries(filterModel).map(([colId, filter]) => ({
			colId,
			label: COLUMN_LABELS[colId] ?? (colId === 'person' ? 'Person' : colId),
			value: formatFilterValue(filter, colId),
		})),
	);

	function removeFilter(colId: string) {
		// The person filter has no grid column, so the grid can't remove it.
		// A destroyed grid (card mode / error remount) falls back to the URL path, like no grid.
		const api = liveGridApi(gridApi);
		if (!api || colId === 'person') return onRemove?.(colId);
		const model = { ...api.getFilterModel() };
		delete model[colId];
		api.setFilterModel(model);
	}

	function removeAllFilters() {
		const api = liveGridApi(gridApi);
		if (!api || 'person' in filterModel) return onClearAll?.();
		api.setFilterModel(null);
	}

	/** Keeps the type filter and drops every other chip. */
	function removeAllButType() {
		const api = liveGridApi(gridApi);
		if (!api || 'person' in filterModel) return onClearAllButType?.();
		const typeFilter = api.getFilterModel()?.type;
		api.setFilterModel(typeFilter ? { type: typeFilter } : null);
	}

	/** On desktop, relocate the chip row into the page header's empty middle (#activity-chips-slot)
	 * so it costs no vertical space above the grid. Mobile keeps it inside the card. */
	function moveToHeaderSlot(node: HTMLElement) {
		const slot = document.getElementById('activity-chips-slot');
		if (!slot || !window.matchMedia('(min-width: 768px)').matches) return;
		slot.appendChild(node);
		node.classList.remove('px-3', 'border-b', 'bg-muted/30');
		node.classList.add('px-2');
		// The row now lives outside this component's markup, so take it out with the component.
		return { destroy: () => node.remove() };
	}
</script>

{#if chips.length > 0}
	<div
		use:moveToHeaderSlot
		class="chips-root flex flex-wrap items-center gap-2 px-3 py-1 border-b border-border bg-muted/30"
	>
		{#each chips as chip (chip.colId)}
			<span
				class="inline-flex items-center gap-1.5 pl-2.5 pr-1 py-1 text-xs rounded-full bg-primary/10 text-primary border border-primary/20"
			>
				<span class="font-semibold">{chip.label}:</span>
				<span class="opacity-80">{chip.value}</span>
				<button
					onclick={() => removeFilter(chip.colId)}
					class="ml-0.5 p-0.5 rounded-full hover:bg-primary/20 transition-colors"
					aria-label="Remove {chip.label} filter"
				>
					<XIcon class="size-3" />
				</button>
			</span>
		{/each}

		<button
			onclick={removeAllFilters}
			class="inline-flex items-center gap-1 px-2 py-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
		>
			<ListXIcon class="size-3.5" />
			Clear all
		</button>

		{#if 'type' in filterModel && chips.length > 1}
			<button
				onclick={removeAllButType}
				class="inline-flex items-center gap-1 px-2 py-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
			>
				<ListXIcon class="size-3.5" />
				Clear all but type
			</button>
		{/if}
	</div>
{/if}
