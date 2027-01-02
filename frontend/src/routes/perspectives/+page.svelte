<script module lang="ts">
	// Start fetching the workspace (and AG Grid) in parallel with Clerk's script so the
	// ClerkLoaded gate doesn't create a serial network chain on the LCP path.
	const perspectivesWorkspaceImport = import('#lib/components/perspectives/PerspectivesWorkspace.svelte');
	perspectivesWorkspaceImport.catch(() => {});
</script>

<script lang="ts">
	import LazyLoadError from '#lib/components/LazyLoadError.svelte';
</script>

<main class="flex flex-col h-[calc(100vh-4rem)]">
	{#await perspectivesWorkspaceImport then { default: PerspectivesWorkspace }}
		<PerspectivesWorkspace />
	{:catch}
		<LazyLoadError what="the perspectives page" />
	{/await}
</main>
