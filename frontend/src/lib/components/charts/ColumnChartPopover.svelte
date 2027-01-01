<script lang="ts">
	import { Popover as PopoverPrimitive } from 'bits-ui';
	import { Popover, PopoverContent } from '#lib/components/shadcn/popover';
	import ColumnChart from './ColumnChart.svelte';
	import type { TopBottom } from '#lib/utils/columnStats';
	import { CHART_TYPES, CHART_TYPE_LABELS, defaultChartType, type ChartType } from '#lib/utils/columnCharts';
	import { chartCaption, chartHeading, MOVIE_NOUN, type ItemNoun } from '#lib/utils/chartReadout';

	let {
		colId,
		label,
		values,
		names = [],
		total,
		ranked,
		format,
		open,
		onClose,
		anchor,
		focusOnOpen = false,
		noun = MOVIE_NOUN,
	}: {
		colId: string;
		label: string;
		values: number[];
		/** Movie title for each entry of `values`, in the same order. */
		names?: string[];
		/** Count of all loaded rows, including those with no value. */
		total: number;
		ranked?: TopBottom;
		format: (n: number) => string;
		open: boolean;
		onClose: () => void;
		/** Element the popover points at; without it the popover floats at its default spot. */
		anchor?: HTMLElement;
		/** Move focus to the selected chart-type button on open (keyboard users). */
		focusOnOpen?: boolean;
		/** What one row is called in the heading, caption and readouts. */
		noun?: ItemNoun;
	} = $props();

	let content = $state<HTMLElement | null>(null);

	// The pick is transient: never persisted, and cleared whenever the popover is closed.
	let picked = $state<ChartType | null>(null);
	const type = $derived(picked ?? defaultChartType(colId));
	const empty = $derived(Math.max(total - values.length, 0));

	$effect(() => {
		if (!open) picked = null;
	});
</script>

<Popover {open} onOpenChange={(o) => !o && onClose()}>
	{#if open}
		<PopoverPrimitive.Portal>
			<PopoverContent
				customAnchor={anchor}
				side="bottom"
				align="start"
				trapFocus={false}
				bind:ref={content}
				onOpenAutoFocus={(e) => {
					e.preventDefault();
					if (focusOnOpen) content?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
				}}
				class="w-72"
				aria-label={`${label} chart`}
				data-testid="column-chart-popover"
			>
				<h3 class="text-foreground mb-1 text-sm font-medium">{chartHeading(label, values.length, noun)}</h3>
				<div role="group" aria-label="Chart type" class="mb-2 flex flex-wrap gap-1">
					{#each CHART_TYPES as t (t)}
						<button
							type="button"
							aria-pressed={t === type}
							class="rounded-full border px-2 py-0.5 text-xs {t === type
								? 'bg-primary text-primary-foreground border-primary'
								: 'border-border bg-secondary text-secondary-foreground hover:bg-accent'}"
							onclick={() => (picked = t)}
						>
							{CHART_TYPE_LABELS[t]}
						</button>
					{/each}
				</div>
				<p class="text-muted-foreground mb-2 text-xs">{chartCaption(type, label, noun)}</p>
				<ColumnChart {type} {values} {names} {total} {ranked} {format} {noun} />
				<p class="text-muted-foreground mt-2 text-xs">
					based on {values.length} loaded {values.length === 1 ? noun.one : noun.many} · {empty} empty
				</p>
			</PopoverContent>
		</PopoverPrimitive.Portal>
	{/if}
</Popover>
