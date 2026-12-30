<script lang="ts">
	import ArrowUpDownIcon from '@lucide/svelte/icons/arrow-up-down';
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
		isNonFeelingMetric,
		type ContentMetricsScope,
		type MetricAggregator,
		type PerspectiveMetric,
	} from '#lib/utils/perspectivesMetrics/registry.js';
	import { CONTENT_TYPE_LABEL, CONTENT_TYPE_SHORT } from './metricCellRenderers.js';

	let {
		rows,
		cols,
		aggs,
		scope,
		sort,
		onSortByMetric,
		onChangeAggregator,
		onOpenDetails,
		onDrillDown,
		onOpenPerspective,
	}: {
		rows: ContentMetricsRow[];
		cols: PerspectiveMetric[];
		aggs: Partial<Record<PerspectiveMetric, MetricAggregator>>;
		scope: ContentMetricsScope;
		sort: string;
		onSortByMetric: (metric: PerspectiveMetric) => void;
		onChangeAggregator: (metric: PerspectiveMetric, agg: MetricAggregator) => void;
		onOpenDetails: (contentId: string) => void;
		onDrillDown: (contentId: string, contentName: string) => void;
		onOpenPerspective: (contentId: string, contentName: string, minePerspectiveId: string | null) => void;
	} = $props();

	let sheetTarget = $state<{ contentId: string; metric: PerspectiveMetric } | null>(null);

	const orderedTileMetrics = $derived.by(() => {
		const active = [...cols];
		if (isNonFeelingMetric(sort) && active.includes(sort)) {
			const rest = active.filter((m) => m !== sort);
			return [sort, ...rest].slice(0, 3);
		}
		return active.slice(0, 3);
	});

	const sheetContext = $derived.by(() => {
		if (!sheetTarget) return null;
		const row = rows.find((r) => r.content.id === sheetTarget!.contentId);
		if (!row) return null;
		const idx = cols.indexOf(sheetTarget.metric);
		const cell = idx >= 0 ? row.cells[idx] ?? null : null;
		return { row, metric: sheetTarget.metric, cell };
	});

	function aggFor(metric: PerspectiveMetric): MetricAggregator {
		return aggs[metric] ?? 'AVG';
	}

	function spreadBounds(cell: MetricCell): { left: number; width: number; avgLeft: number | null } {
		const minPct = Math.max(0, Math.min(100, (cell.all?.min ?? 0) / 100));
		const maxPct = Math.max(minPct, Math.min(100, (cell.all?.max ?? 0) / 100));
		const width = Math.max(3, maxPct - minPct);
		const avg = cell.all?.avg;
		const avgLeft = avg != null && Number.isFinite(avg) ? Math.max(0, Math.min(100, avg / 100)) : null;
		return { left: minPct, width, avgLeft };
	}

	function aggregateField(all: MetricAggregates | null, agg: MetricAggregator): string {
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

	function rowHasContested(row: ContentMetricsRow): boolean {
		if (scope !== 'EVERYONE') return false;
		return orderedTileMetrics.some((metric) => {
			const idx = cols.indexOf(metric);
			const cell = idx >= 0 ? row.cells[idx] : undefined;
			return Boolean(cell && isContested(cell.all?.stddev, cell.n));
		});
	}

	$effect(() => {
		if (!sheetContext) return;
		function handleKeydown(e: KeyboardEvent) {
			if (e.key === 'Escape') {
				e.stopPropagation();
				sheetTarget = null;
			}
		}
		document.addEventListener('keydown', handleKeydown, { capture: true });
		return () => document.removeEventListener('keydown', handleKeydown, { capture: true });
	});
</script>

<div class="space-y-3 p-3 font-sans">
	{#each rows as row (row.content.id)}
		{@const title = row.content.displayTitle || row.content.name}
		{@const hasMine = row.minePerspectiveID != null}
		{@const contestedRow = rowHasContested(row)}
		<article class="rounded-xl border border-border bg-card p-3.5 shadow-xs space-y-3">
			<div class="flex items-start justify-between gap-2.5">
				<div class="min-w-0 flex-1 space-y-1">
					<div class="flex items-center gap-2 min-w-0">
						<span class="shrink-0 inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold bg-muted text-foreground border border-border">
							{CONTENT_TYPE_SHORT[row.content.contentType] ?? row.content.contentType.slice(0, 2).toUpperCase()}
						</span>
						<span class="text-[11px] text-muted-foreground truncate">
							{CONTENT_TYPE_LABEL[row.content.contentType] ?? row.content.contentType}
						</span>
					</div>
					<button
						type="button"
						onclick={() => onOpenDetails(row.content.id)}
						class="block w-full text-left text-sm font-medium text-foreground hover:text-primary leading-snug line-clamp-2 cursor-pointer"
					>
						{title}
					</button>
				</div>

				<button
					type="button"
					aria-label={hasMine ? 'Edit your perspective' : 'Add perspective'}
					onclick={() => onOpenPerspective(row.content.id, title, row.minePerspectiveID)}
					class="shrink-0 inline-flex items-center justify-center size-8 rounded-full border cursor-pointer {hasMine
						? 'border-primary/40 bg-primary/15 text-primary text-sm'
						: 'border-border bg-background text-muted-foreground hover:text-foreground text-base font-medium'}"
				>
					{hasMine ? '◉' : '+'}
				</button>
			</div>

			<div class="grid grid-cols-3 gap-2">
				{#each orderedTileMetrics as metric (metric)}
					{@const idx = cols.indexOf(metric)}
					{@const cell = idx >= 0 ? row.cells[idx] ?? null : null}
					{@const agg = aggFor(metric)}
					{@const def = getMetricDefinition(metric)}
					{@const aggDef = getAggregatorDefinition(agg)}
					{@const contested = Boolean(cell && isContested(cell.all?.stddev, cell.n) && scope === 'EVERYONE')}
					{@const showBar = Boolean(cell && scope === 'EVERYONE' && cell.n >= 2 && cell.all?.min != null && cell.all?.max != null)}
					<button
						type="button"
						onclick={() => (sheetTarget = { contentId: row.content.id, metric })}
						class="flex flex-col justify-between rounded-lg border border-border/80 bg-muted/40 hover:bg-accent/60 p-2 text-left transition-colors cursor-pointer"
					>
						<div class="w-full">
							<span class="block text-[10px] font-semibold uppercase tracking-wide text-muted-foreground truncate">
								{def?.label ?? metric}
							</span>
						</div>

						<div class="mt-1 flex items-baseline justify-between gap-1 w-full">
							<span class="inline-flex items-center gap-1">
								{#if contested}
									<FlagIcon class="size-3 shrink-0 text-rating-neutral" aria-label="Contested ratings" />
								{/if}
								<span class="text-sm font-semibold tabular-nums {cell?.value != null ? 'text-foreground' : 'text-muted-foreground'}">
									{formatMetricValue(agg, cell?.value)}
								</span>
							</span>
							<span class="shrink-0 text-[10px] lowercase text-muted-foreground">
								{aggDef.chip}
							</span>
						</div>

						<div class="mt-1 flex items-center justify-between gap-1 min-h-3 w-full">
							{#if showBar && cell}
								{@const bar = spreadBounds(cell)}
								<div class="relative h-1 flex-1 rounded-full bg-muted overflow-hidden" aria-hidden="true">
									<div
										class="absolute inset-y-0 rounded-full {contested ? 'bg-rating-neutral/60' : 'bg-primary/40'}"
										style="left: {bar.left}%; width: {bar.width}%;"
									></div>
									{#if bar.avgLeft !== null}
										<div class="absolute inset-y-0 w-0.5 bg-foreground" style="left: calc({bar.avgLeft}% - 1px);"></div>
									{/if}
								</div>
							{:else}
								<span></span>
							{/if}
							{#if cell && agg !== 'COUNT' && cell.n > 0}
								<span
									class="text-[10px] tabular-nums {cell.lowSample ? 'italic text-muted-foreground/70' : 'text-muted-foreground'}"
									title={cell.lowSample ? 'Small sample (<3)' : undefined}
								>
									n {cell.n}
								</span>
							{/if}
						</div>
					</button>
				{/each}
			</div>

			<div class="flex items-center justify-between gap-2 pt-1 border-t border-border/60 text-xs">
				<div>
					{#if contestedRow}
						<span class="inline-flex items-center gap-1 rounded-full border border-rating-neutral/30 bg-rating-neutral/10 px-2 py-0.5 text-[11px] font-medium text-rating-neutral">
							<FlagIcon class="size-3" aria-hidden="true" />
							Contested
						</span>
					{/if}
				</div>

				{#if row.contributors === 0 && !row.minePerspectiveID}
					<span class="text-muted-foreground/70">No perspectives yet</span>
				{:else}
					<button
						type="button"
						onclick={() => onDrillDown(row.content.id, title)}
						class="font-medium text-muted-foreground hover:text-primary transition-colors cursor-pointer"
					>
						{row.contributors > 0
							? `${row.contributors} ${row.contributors === 1 ? 'perspective' : 'perspectives'} ›`
							: 'Your perspective ›'}
					</button>
				{/if}
			</div>
		</article>
	{/each}
</div>

{#if sheetContext}
	{@const { row, metric, cell } = sheetContext}
	{@const agg = aggFor(metric)}
	{@const def = getMetricDefinition(metric)}
	{@const aggDef = getAggregatorDefinition(agg)}
	{@const title = row.content.displayTitle || row.content.name}
	{@const contested = Boolean(cell && isContested(cell.all?.stddev, cell.n))}
	<div
		role="presentation"
		onclick={() => (sheetTarget = null)}
		class="fixed inset-0 z-40 bg-foreground/20 backdrop-blur-[1px]"
	></div>
	<div
		role="dialog"
		aria-modal="true"
		aria-label="{def?.label ?? metric} details"
		class="fixed inset-x-0 bottom-0 z-50 bg-popover text-popover-foreground border-t border-border rounded-t-2xl shadow-lg p-4 max-h-[85vh] overflow-y-auto font-sans space-y-4"
	>
		<div class="flex items-start justify-between gap-3">
			<div class="min-w-0">
				<p class="text-xs text-muted-foreground truncate">{title}</p>
				<h3 class="mt-0.5 text-base font-semibold text-foreground tabular-nums">
					{def?.label ?? metric} ({aggDef.label}): {formatMetricValue(agg, cell?.value)}
				</h3>
			</div>
			<button
				type="button"
				aria-label="Close detail sheet"
				onclick={() => (sheetTarget = null)}
				class="rounded-md p-1 text-muted-foreground hover:text-foreground hover:bg-accent cursor-pointer"
			>
				<XIcon class="size-4" aria-hidden="true" />
			</button>
		</div>

		{#if contested}
			<div class="flex items-center gap-1.5 text-xs text-rating-neutral">
				<FlagIcon class="size-3.5 shrink-0" aria-hidden="true" />
				<span>Contested — high spread across ratings</span>
			</div>
		{/if}
		{#if cell?.lowSample && cell.n > 0 && scope === 'EVERYONE'}
			<p class="text-xs italic text-muted-foreground">Small sample (fewer than 3 contributors)</p>
		{/if}

		{#if cell}
			<dl class="grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-lg border border-border bg-muted/30 p-3 text-xs tabular-nums">
				<div class="flex justify-between gap-2">
					<dt class="text-muted-foreground">Rated by</dt>
					<dd class="font-medium text-foreground">
						{scope === 'MINE' ? 'your perspective' : `${cell.n}`}
					</dd>
				</div>
				{#each AGGREGATOR_DEFINITIONS as a (a.aggregator)}
					<div class="flex justify-between gap-2">
						<dt class="text-muted-foreground">{a.label}</dt>
						<dd class="font-medium text-foreground">{aggregateField(cell.all, a.aggregator)}</dd>
					</div>
				{/each}
				{#if scope === 'EVERYONE'}
					<div class="flex justify-between gap-2">
						<dt class="text-muted-foreground">Mine</dt>
						<dd class="font-medium text-foreground">
							{cell.mine != null && Number.isFinite(cell.mine) ? formatRating(cell.mine) : '—'}
						</dd>
					</div>
				{/if}
			</dl>
		{/if}

		<div class="space-y-1.5">
			<div class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
				Change measure
			</div>
			<div class="flex flex-wrap gap-1.5">
				{#each AGGREGATOR_DEFINITIONS as a (a.aggregator)}
					{@const active = a.aggregator === agg}
					<button
						type="button"
						onclick={() => onChangeAggregator(metric, a.aggregator)}
						class="rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer {active
							? 'border-primary bg-primary text-primary-foreground'
							: 'border-border bg-background text-foreground hover:bg-accent'}"
					>
						{a.label}
					</button>
				{/each}
			</div>
		</div>

		<div class="flex items-center justify-between gap-2 pt-2 border-t border-border">
			<button
				type="button"
				onclick={() => {
					onSortByMetric(metric);
					sheetTarget = null;
				}}
				class="inline-flex items-center gap-1.5 rounded-md border border-input bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent cursor-pointer"
			>
				<ArrowUpDownIcon class="size-3.5" aria-hidden="true" />
				Sort by this
			</button>
			<button
				type="button"
				onclick={() => {
					onDrillDown(row.content.id, title);
					sheetTarget = null;
				}}
				class="inline-flex items-center rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 cursor-pointer"
			>
				See perspectives →
			</button>
		</div>
	</div>
{/if}
