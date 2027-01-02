<script lang="ts">
	import CheckIcon from '@lucide/svelte/icons/check';
	import {
		AGGREGATOR_DEFINITIONS,
		getAggregatorDefinition,
		getMetricDefinition,
		type MetricAggregator,
		type PerspectiveMetric,
	} from '#lib/utils/perspectivesMetrics/registry.js';

	let {
		metric,
		current,
		anchorRect,
		onSelect,
		onApplyAll,
		onClose,
	}: {
		metric: PerspectiveMetric;
		current: MetricAggregator;
		anchorRect: DOMRect | null;
		onSelect: (agg: MetricAggregator) => void;
		onApplyAll: (agg: MetricAggregator) => void;
		onClose: () => void;
	} = $props();

	let menuEl = $state<HTMLDivElement | null>(null);

	const metricDef = $derived(getMetricDefinition(metric));
	const currentDef = $derived(getAggregatorDefinition(current));

	/** The chip that opens this menu toggles it on click, so its own press must not close it first. */
	function isChipFor(target: EventTarget | null, chipMetric: PerspectiveMetric): boolean {
		const chip = target instanceof Element ? target.closest<HTMLElement>('[data-agg-chip]') : null;
		return chip?.dataset.aggChip === chipMetric;
	}

	const position = $derived.by(() => {
		if (!anchorRect) return { left: 16, top: 16 };
		const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
		const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
		const width = menuEl?.offsetWidth || 272;
		const height = menuEl?.offsetHeight || 310;
		const left = Math.max(8, Math.min(anchorRect.left, vw - width - 8));
		let top = anchorRect.bottom + 6;
		if (top + height > vh - 8 && anchorRect.top - height - 6 >= 8) {
			top = anchorRect.top - height - 6;
		} else {
			top = Math.max(8, Math.min(top, vh - height - 8));
		}
		return { left, top };
	});

	$effect(() => {
		function handleKeydown(e: KeyboardEvent) {
			if (e.key === 'Escape') {
				e.stopPropagation();
				onClose();
			}
		}
		function handleMouseDown(e: MouseEvent) {
			if (menuEl && !menuEl.contains(e.target as Node) && !isChipFor(e.target, metric)) {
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
</script>

<div
	bind:this={menuEl}
	role="menu"
	aria-label="{metricDef?.label ?? metric} aggregator"
	style="left: {position.left}px; top: {position.top}px;"
	class="fixed z-50 w-72 bg-popover text-popover-foreground border border-border rounded-lg shadow-lg p-1.5 font-sans"
>
	<div class="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
		{metricDef?.label ?? metric} measure
	</div>

	<div class="space-y-0.5">
		{#each AGGREGATOR_DEFINITIONS as def (def.aggregator)}
			{@const active = def.aggregator === current}
			<button
				type="button"
				role="menuitemradio"
				aria-checked={active}
				onclick={() => onSelect(def.aggregator)}
				class="w-full flex items-start gap-2 rounded-md px-2.5 py-1.5 text-left transition-colors cursor-pointer {active
					? 'bg-accent text-accent-foreground'
					: 'hover:bg-accent/60'}"
			>
				<span class="mt-0.5 size-4 shrink-0 flex items-center justify-center text-primary">
					{#if active}
						<CheckIcon class="size-3.5" aria-hidden="true" />
					{/if}
				</span>
				<span class="min-w-0 flex-1">
					<span class="block text-xs font-medium text-foreground">{def.label}</span>
					<span class="block text-[11px] text-muted-foreground leading-snug">{def.describe}</span>
				</span>
			</button>
		{/each}
	</div>

	<div class="mt-1.5 pt-1.5 border-t border-border">
		<button
			type="button"
			onclick={() => onApplyAll(current)}
			class="w-full rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-primary hover:bg-accent transition-colors cursor-pointer"
		>
			Apply {currentDef.label} to all columns
		</button>
	</div>
</div>
