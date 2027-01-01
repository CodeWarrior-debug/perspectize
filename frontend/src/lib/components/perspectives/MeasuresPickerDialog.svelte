<script lang="ts">
	import {
		Button,
		Dialog,
		DialogContent,
		DialogDescription,
		DialogFooter,
		DialogHeader,
		DialogTitle,
		Input,
	} from '#lib/components/shadcn/index.js';
	import {
		AGGREGATOR_DEFINITIONS,
		DEFAULT_METRIC_COLUMNS,
		MAX_GATHER_ALL_COLUMNS,
		METRIC_DEFINITIONS,
		getAggregatorDefinition,
		isBoundOnScale,
		type MetricAggregator,
		type PerspectiveMetric,
	} from '#lib/utils/perspectivesMetrics/registry.js';
	import type { MetricRangeFilter, PerspectivesUrlState } from '#lib/utils/perspectivesMetrics/urlState.js';

	let {
		open,
		urlState,
		onClose,
		onApply,
	}: {
		open: boolean;
		urlState: PerspectivesUrlState;
		onClose: () => void;
		onApply: (patch: Partial<PerspectivesUrlState>) => void;
	} = $props();

	type RangeDraft = Record<string, { min: string; max: string }>;

	let draftCols = $state<PerspectiveMetric[]>([...DEFAULT_METRIC_COLUMNS]);
	let draftAggs = $state<Partial<Record<PerspectiveMetric, MetricAggregator>>>({});
	let draftRanges = $state<RangeDraft>({});
	let setAllChoice = $state<string>('');
	let wasOpen = false;

	function syncFromState(source: PerspectivesUrlState) {
		draftCols = [...source.cols];
		draftAggs = { ...source.aggs };
		const nextRanges: RangeDraft = {};
		for (const r of source.ranges) {
			nextRanges[r.metric] = {
				min: r.min !== undefined ? String(r.min) : '',
				max: r.max !== undefined ? String(r.max) : '',
			};
		}
		draftRanges = nextRanges;
		setAllChoice = '';
	}

	$effect(() => {
		const isOpen = open;
		if (isOpen && !wasOpen) {
			syncFromState(urlState);
		}
		wasOpen = isOpen;
	});

	function activeAgg(metric: PerspectiveMetric): MetricAggregator {
		return draftAggs[metric] ?? 'AVG';
	}

	/** A count and a rating mean different things, so a range typed in one unit goes when the measure switches to the other. */
	function dropRangeOnUnitChange(metric: PerspectiveMetric, next: MetricAggregator) {
		if (getAggregatorDefinition(activeAgg(metric)).unit === getAggregatorDefinition(next).unit) return;
		const ranges = { ...draftRanges };
		delete ranges[metric];
		draftRanges = ranges;
	}

	function toggleMetric(metric: PerspectiveMetric, checked: boolean) {
		if (checked) {
			if (draftCols.includes(metric) || draftCols.length >= MAX_GATHER_ALL_COLUMNS) return;
			draftCols = [...draftCols, metric];
		} else {
			if (draftCols.length <= 1) return;
			draftCols = draftCols.filter((m) => m !== metric);
		}
	}

	function setMetricAgg(metric: PerspectiveMetric, agg: MetricAggregator) {
		dropRangeOnUnitChange(metric, agg);
		const next = { ...draftAggs };
		if (agg === 'AVG') {
			delete next[metric];
		} else {
			next[metric] = agg;
		}
		draftAggs = next;
	}

	function handleSetAll(value: string) {
		if (!value) return;
		const agg = value as MetricAggregator;
		const next: Partial<Record<PerspectiveMetric, MetricAggregator>> = { ...draftAggs };
		for (const metric of draftCols) {
			dropRangeOnUnitChange(metric, agg);
			if (agg === 'AVG') delete next[metric];
			else next[metric] = agg;
		}
		draftAggs = next;
		setAllChoice = '';
	}

	function updateRange(metric: PerspectiveMetric, bound: 'min' | 'max', value: string) {
		const prev = draftRanges[metric] ?? { min: '', max: '' };
		draftRanges = {
			...draftRanges,
			[metric]: { ...prev, [bound]: value },
		};
	}

	function clearRanges() {
		draftRanges = {};
	}

	function hasRangeDraft(metric: string): boolean {
		const entry = draftRanges[metric];
		return !!entry && (entry.min.trim() !== '' || entry.max.trim() !== '');
	}

	function resetDefaults() {
		draftCols = [...DEFAULT_METRIC_COLUMNS];
		draftAggs = {};
		draftRanges = {};
		setAllChoice = '';
	}

	function parseBoundValue(raw: string, unit: 'rating' | 'count'): number | undefined | null {
		const trimmed = raw.trim();
		if (trimmed === '') return undefined;
		const num = Number(trimmed);
		return Number.isFinite(num) && isBoundOnScale(unit, num) ? num : null;
	}

	const rangeValidation = $derived.by(() => {
		const errors: Record<string, string> = {};
		const parsed: MetricRangeFilter[] = [];
		for (const metric of draftCols) {
			const entry = draftRanges[metric];
			if (!entry || (entry.min.trim() === '' && entry.max.trim() === '')) continue;
			const unit = getAggregatorDefinition(activeAgg(metric)).unit;
			const min = parseBoundValue(entry.min, unit);
			const max = parseBoundValue(entry.max, unit);
			if (min === null || max === null) {
				errors[metric] = unit === 'count' ? 'Enter whole numbers ≥ 0' : 'Enter values between 0 and 10';
				continue;
			}
			if (min !== undefined && max !== undefined && min > max) {
				errors[metric] = 'Min cannot exceed max';
				continue;
			}
			if (min !== undefined || max !== undefined) {
				parsed.push({
					metric,
					...(min !== undefined ? { min } : {}),
					...(max !== undefined ? { max } : {}),
				});
			}
		}
		return { errors, parsed, hasErrors: Object.keys(errors).length > 0 };
	});

	const hasAnyRange = $derived(Object.values(draftRanges).some((r) => r.min.trim() !== '' || r.max.trim() !== ''));

	function handleApply() {
		if (rangeValidation.hasErrors) return;
		const cleanAggs: Partial<Record<PerspectiveMetric, MetricAggregator>> = {};
		for (const metric of draftCols) {
			const agg = draftAggs[metric];
			if (agg && agg !== 'AVG') cleanAggs[metric] = agg;
		}
		// A breakout measure has no inputs here, but its range still filters the rows. Keep it,
		// with its aggregator, unless the reader cleared it.
		const carried = urlState.ranges.filter(
			(r) => !urlState.cols.includes(r.metric) && !draftCols.includes(r.metric) && hasRangeDraft(r.metric),
		);
		for (const r of carried) {
			const agg = draftAggs[r.metric];
			if (agg && agg !== 'AVG') cleanAggs[r.metric] = agg;
		}
		onApply({
			cols: [...draftCols],
			aggs: cleanAggs,
			ranges: [...rangeValidation.parsed, ...carried],
		});
		onClose();
	}
</script>

<Dialog
	{open}
	onOpenChange={(next) => {
		if (!next) onClose();
	}}
>
	<DialogContent class="max-w-2xl font-sans">
		<DialogHeader>
			<DialogTitle>Measures &amp; Filters</DialogTitle>
			<DialogDescription>
				Choose up to {MAX_GATHER_ALL_COLUMNS} metric columns, their summary measure, and optional range filters.
			</DialogDescription>
		</DialogHeader>

		<div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border text-xs">
			<span class="font-medium text-foreground tabular-nums">
				{draftCols.length} / {MAX_GATHER_ALL_COLUMNS} max
			</span>
			<div class="flex items-center gap-2">
				<label for="set-all-agg" class="text-muted-foreground">Set all to...</label>
				<select
					id="set-all-agg"
					value={setAllChoice}
					onchange={(e) => handleSetAll(e.currentTarget.value)}
					class="rounded-md border border-input bg-background px-2 py-1 text-xs text-foreground"
				>
					<option value="">Choose measure</option>
					{#each AGGREGATOR_DEFINITIONS as def (def.aggregator)}
						<option value={def.aggregator}>{def.label}</option>
					{/each}
				</select>
				<Button type="button" variant="outline" size="sm" onclick={clearRanges} disabled={!hasAnyRange}>
					Clear ranges
				</Button>
			</div>
		</div>

		<div class="max-h-[55vh] overflow-y-auto divide-y divide-border/60 pr-1">
			{#each METRIC_DEFINITIONS as def (def.metric)}
				{@const selected = draftCols.includes(def.metric)}
				{@const disableToggle =
					(!selected && draftCols.length >= MAX_GATHER_ALL_COLUMNS) || (selected && draftCols.length <= 1)}
				{@const agg = activeAgg(def.metric)}
				{@const unit = getAggregatorDefinition(agg).unit}
				{@const range = draftRanges[def.metric] ?? { min: '', max: '' }}
				{@const error = rangeValidation.errors[def.metric]}
				<div class="py-2.5 space-y-2">
					<div class="flex flex-wrap items-center justify-between gap-3">
						<label class="flex items-start gap-2.5 min-w-0 flex-1 cursor-pointer">
							<input
								type="checkbox"
								checked={selected}
								disabled={disableToggle}
								onchange={(e) => toggleMetric(def.metric, e.currentTarget.checked)}
								class="mt-0.5 size-4 rounded border-input accent-primary disabled:opacity-40"
							/>
							<span class="min-w-0">
								<span class="block text-sm font-medium text-foreground">{def.label}</span>
								<span class="block text-xs text-muted-foreground">{def.gloss}</span>
							</span>
						</label>

						{#if selected}
							<div class="flex items-center gap-2 shrink-0">
								<select
									aria-label="{def.label} measure"
									value={agg}
									onchange={(e) => setMetricAgg(def.metric, e.currentTarget.value as MetricAggregator)}
									class="rounded-md border border-input bg-background px-2 py-1 text-xs text-foreground"
								>
									{#each AGGREGATOR_DEFINITIONS as a (a.aggregator)}
										<option value={a.aggregator}>{a.label}</option>
									{/each}
								</select>

								<div class="flex items-center gap-1 text-xs tabular-nums">
									<Input
										type="number"
										aria-label="{def.label} min"
										placeholder={unit === 'count' ? 'Min' : '0'}
										min={0}
										max={unit === 'count' ? undefined : 10}
										step={unit === 'count' ? 1 : 0.1}
										value={range.min}
										oninput={(e) => updateRange(def.metric, 'min', e.currentTarget.value)}
										class="h-7 w-16 px-2 text-xs tabular-nums"
									/>
									<span class="text-muted-foreground">–</span>
									<Input
										type="number"
										aria-label="{def.label} max"
										placeholder={unit === 'count' ? 'Max' : '10'}
										min={0}
										max={unit === 'count' ? undefined : 10}
										step={unit === 'count' ? 1 : 0.1}
										value={range.max}
										oninput={(e) => updateRange(def.metric, 'max', e.currentTarget.value)}
										class="h-7 w-16 px-2 text-xs tabular-nums"
									/>
								</div>
							</div>
						{/if}
					</div>
					{#if error}
						<p class="pl-6 text-xs text-destructive">{error}</p>
					{/if}
				</div>
			{/each}
		</div>

		<DialogFooter class="flex items-center justify-between gap-2 pt-2 border-t border-border sm:justify-between">
			<Button type="button" variant="outline" size="sm" onclick={resetDefaults}>Reset to defaults</Button>
			<div class="flex items-center gap-2">
				<Button type="button" variant="outline" onclick={onClose}>Cancel</Button>
				<Button type="button" onclick={handleApply} disabled={rangeValidation.hasErrors}>Apply</Button>
			</div>
		</DialogFooter>
	</DialogContent>
</Dialog>
