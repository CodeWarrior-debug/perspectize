<script lang="ts">
	import { useMe } from '#lib/queries/users/useMe.svelte.js';
	import { JEEVES_DEV, WEBMCP } from '#lib/assistant/config';

	/**
	 * Mounts the assistant for testers and above. The parts load on demand, so
	 * their code stays out of everyone else's first page load.
	 */
	let { panel = JEEVES_DEV, webmcp = WEBMCP }: { panel?: boolean; webmcp?: boolean } = $props();

	const me = useMe();
</script>

{#if me.canPreview}
	{#if panel}
		{#await import('./AssistantPanel.svelte') then { default: AssistantPanel }}
			<AssistantPanel />
		{:catch}
			<!-- A failed download leaves the assistant out; the page works without it. -->
		{/await}
	{/if}
	{#if webmcp}
		{#await import('./WebMCPTools.svelte') then { default: WebMCPTools }}
			<WebMCPTools />
		{:catch}
			<!-- As above: nothing to show. -->
		{/await}
	{/if}
{/if}
