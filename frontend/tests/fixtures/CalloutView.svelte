<script lang="ts">
	import ColumnRelevanceCallout from '#lib/components/ColumnRelevanceCallout.svelte';

	let on = $state(true);
</script>

<!-- The callout leads the template, as it does in the rollup. -->
{#if on}
	<ColumnRelevanceCallout onPickType={() => {}} onChooseColumns={() => {}} />
{/if}

<div data-testid="view-body">rows</div>
