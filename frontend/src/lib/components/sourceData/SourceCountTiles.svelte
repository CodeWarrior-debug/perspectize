<script lang="ts">
	import { formatCount } from '#lib/utils/formatting.js';
	import { sourceDataCellText, type SourceDataCellState } from '#lib/utils/sourceDataExpiry.js';

	let {
		viewCount,
		likeCount,
		state,
	}: { viewCount: number | null; likeCount: number | null; state: SourceDataCellState } = $props();

	const tiles = $derived([
		{ label: 'Views', value: viewCount },
		{ label: 'Likes', value: likeCount },
	]);
</script>

{#each tiles as tile (tile.label)}
	<div class="rounded-lg border border-border bg-muted px-3 py-2.5">
		<div class="text-[11px] tracking-wide text-muted-foreground uppercase">{tile.label}</div>
		<div
			class="mt-0.5 font-slot-cell font-[family-name:var(--font-family-serif)] text-[15px] font-bold text-foreground"
		>
			{sourceDataCellText(state, formatCount(tile.value))}
		</div>
	</div>
{/each}
