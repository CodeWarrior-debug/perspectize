<script lang="ts">
	import CalloutView from './CalloutView.svelte';

	let { show }: { show: boolean } = $props();
</script>

<div data-testid="card">
	{#if show}
		<CalloutView />
	{:else}
		<p>other view</p>
	{/if}
</div>
