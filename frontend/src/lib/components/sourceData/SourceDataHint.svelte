<script lang="ts">
	import { sourceDataExpiredHint, type SourceDataCellState } from '#lib/utils/sourceDataExpiry.js';

	let { state }: { state: SourceDataCellState } = $props();
</script>

{#if state !== 'fresh'}
	<div class="mt-1.5 text-[11px] text-muted-foreground" data-testid="source-data-expired-hint">
		{sourceDataExpiredHint(state !== 'expired-signed-out')}
	</div>
{/if}
