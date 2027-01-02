<script lang="ts">
	import CheckIcon from '@lucide/svelte/icons/check';
	import CopyIcon from '@lucide/svelte/icons/copy';
	import FlagIcon from '@lucide/svelte/icons/flag';
	import XIcon from '@lucide/svelte/icons/x';
	import type { ContentMetricsRow, MetricAggregates, MetricCell } from '#lib/queries/metrics/index.js';
	import {
		AGGREGATOR_DEFINITIONS,
		formatMetricValue,
		formatRating,
		getAggregatorDefinition,
		getMetricDefinition,
		isContested,
		type ContentMetricsScope,
		type MetricAggregator,
		type PerspectiveMetric,
	} from '#lib/utils/perspectivesMetrics/registry.js';

	let {
		row,
		metric,
		aggregator,
		cell,
		scope,
		anchorRect,
		anchorEl = null,
		pinned,
		onEnter,
		onLeave,
		onClose,
		onDrillDown,
	}: {
		row: ContentMetricsRow;
		metric: PerspectiveMetric;
		aggregator: MetricAggregator;
		cell: MetricCell;
		scope: ContentMetricsScope;
		anchorRect: DOMRect;
		/** The cell the tooltip belongs to: a press on it is left to that cell's click. */
		anchorEl?: HTMLElement | null;
		pinned: boolean;
		onEnter: () => void;
		onLeave: () => void;
		onClose: () => void;
		onDrillDown: () => void;
	} = $props();

	let tooltipEl = $state<HTMLDivElement | null>(null);
	let copied = $state(false);
	let copyTimer: ReturnType<typeof setTimeout> | undefined;

	const metricDef = $derived(getMetricDefinition(metric));
	const aggDef = $derived(getAggregatorDefinition(aggregator));
	const contested = $derived(isContested(cell.all?.stddev, cell.n));

	const titleText = $derived.by(() => {
		const label = metricDef?.label ?? metric;
		if (cell.value != null && Number.isFinite(cell.value)) {
			return `${aggDef.label} ${label}: ${formatMetricValue(aggregator, cell.value)}`;
		}
		if (aggregator === 'STDDEV' && cell.n > 0 && cell.n < 2) {
			return 'Std dev needs at least 2 ratings';
		}
		return 'No ratings yet';
	});

	const position = $derived.by(() => {
		const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
		const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
		const width = tooltipEl?.offsetWidth || 272;
		const height = tooltipEl?.offsetHeight || 290;
		const left = Math.max(8, Math.min(anchorRect.left, vw - width - 8));
		let top = anchorRect.bottom + 6;
		if (top + height > vh - 8 && anchorRect.top - height - 6 >= 8) {
			top = anchorRect.top - height - 6;
		} else {
			top = Math.max(8, Math.min(top, vh - height - 8));
		}
		return { left, top };
	});

	function aggregateFieldValue(all: MetricAggregates | null, agg: MetricAggregator): string {
		if (!all) return '—';
		const raw =
			agg === 'AVG'
				? all.avg
				: agg === 'MEDIAN'
					? all.median
					: agg === 'COUNT'
						? all.count
						: agg === 'MIN'
							? all.min
							: agg === 'MAX'
								? all.max
								: all.stddev;
		const formatted = formatMetricValue(agg, raw);
		return agg === 'STDDEV' && raw != null && Number.isFinite(raw) ? `±${formatted}` : formatted;
	}

	async function handleCopy() {
		if (cell.value == null || !Number.isFinite(cell.value)) return;
		try {
			await navigator.clipboard.writeText(formatMetricValue(aggregator, cell.value));
			copied = true;
			clearTimeout(copyTimer);
			copyTimer = setTimeout(() => {
				copied = false;
			}, 1500);
		} catch {
			// Clipboard API unavailable in some non-secure contexts
		}
	}

	$effect(() => {
		if (!pinned) return;
		function handleKeydown(e: KeyboardEvent) {
			if (e.key === 'Escape') {
				e.stopPropagation();
				onClose();
			}
		}
		function handleMouseDown(e: MouseEvent) {
			if (tooltipEl && !tooltipEl.contains(e.target as Node) && !anchorEl?.contains(e.target as Node)) {
				onClose();
			}
		}
		document.addEventListener('keydown', handleKeydown, { capture: true });
		document.addEventListener('mousedown', handleMouseDown, { capture: true });
		return () => {
			document.removeEventListener('keydown', handleKeydown, { capture: true });
			document.removeEventListener('mousedown', handleMouseDown, { capture: true });
		};
	});

	$effect(() => {
		return () => clearTimeout(copyTimer);
	});
</script>

<div
	bind:this={tooltipEl}
	role={pinned ? 'dialog' : 'tooltip'}
	aria-label="{metricDef?.label ?? metric} details"
	style="left: {position.left}px; top: {position.top}px;"
	onpointerenter={onEnter}
	onpointerleave={onLeave}
	class="fixed z-50 w-72 bg-popover text-popover-foreground border border-border rounded-lg shadow-lg p-3 font-sans text-xs"
>
	<div class="flex items-start justify-between gap-2">
		<div class="min-w-0">
			<div class="font-medium text-foreground truncate" title={row.content.displayTitle || row.content.name}>
				{row.content.displayTitle || row.content.name}
			</div>
			<div class="mt-0.5 text-sm font-semibold tabular-nums text-foreground">
				{titleText}
			</div>
		</div>
		{#if pinned}
			<button
				type="button"
				aria-label="Close details"
				onclick={onClose}
				class="shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground hover:bg-accent cursor-pointer"
			>
				<XIcon class="size-3.5" aria-hidden="true" />
			</button>
		{/if}
	</div>

	{#if contested}
		<div class="mt-2 flex items-center gap-1.5 text-[11px] text-rating-neutral">
			<FlagIcon class="size-3 shrink-0" aria-hidden="true" />
			<span>Contested — high spread across ratings</span>
		</div>
	{/if}

	{#if cell.lowSample && cell.n > 0 && scope === 'EVERYONE'}
		<div class="mt-1 text-[11px] italic text-muted-foreground">Small sample (fewer than 3 contributors)</div>
	{/if}

	<dl class="mt-2.5 pt-2 border-t border-border space-y-1 tabular-nums">
		<div class="flex items-center justify-between gap-3">
			<dt class="text-muted-foreground">Rated by</dt>
			<dd class="font-medium text-foreground">
				{scope === 'MINE' ? 'your perspective' : `${cell.n} ${cell.n === 1 ? 'person' : 'people'}`}
			</dd>
		</div>

		{#each AGGREGATOR_DEFINITIONS as def (def.aggregator)}
			{@const isCurrent = def.aggregator === aggregator}
			<div class="flex items-center justify-between gap-3 {isCurrent ? 'font-medium text-foreground' : ''}">
				<dt class={isCurrent ? 'text-foreground' : 'text-muted-foreground'}>{def.label}</dt>
				<dd class="text-foreground">{aggregateFieldValue(cell.all, def.aggregator)}</dd>
			</div>
		{/each}

		{#if scope === 'EVERYONE'}
			<div class="flex items-center justify-between gap-3 pt-1 border-t border-border/60">
				<dt class="text-muted-foreground">Mine</dt>
				<dd class="font-medium text-foreground">
					{cell.mine != null && Number.isFinite(cell.mine) ? formatRating(cell.mine) : '—'}
				</dd>
			</div>
		{/if}
	</dl>

	<div class="mt-2.5 pt-2 border-t border-border flex items-center justify-between gap-2">
		{#if cell.value != null && Number.isFinite(cell.value)}
			<button
				type="button"
				onclick={handleCopy}
				class="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground hover:bg-accent transition-colors cursor-pointer"
			>
				{#if copied}
					<CheckIcon class="size-3 text-rating-positive" aria-hidden="true" />
					<span>Copied</span>
				{:else}
					<CopyIcon class="size-3" aria-hidden="true" />
					<span>Copy</span>
				{/if}
			</button>
		{:else}
			<span></span>
		{/if}

		<button
			type="button"
			onclick={onDrillDown}
			class="inline-flex items-center rounded px-2 py-1 text-[11px] font-medium text-primary hover:bg-accent transition-colors cursor-pointer"
		>
			See perspectives →
		</button>
	</div>
</div>
