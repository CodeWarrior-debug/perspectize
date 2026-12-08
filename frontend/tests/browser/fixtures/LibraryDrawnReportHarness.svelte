<script lang="ts">
	import { onMount } from 'svelte';
	import { createLibraryDrawnReport } from '#lib/components/library/useLibraryDrawnReport.svelte.js';

	let { loading, rows }: { loading: boolean; rows: number } = $props();

	const report = createLibraryDrawnReport({
		key: () => 'grid-query',
		cardMode: () => false,
		loading: () => loading,
		rows: () => rows,
	});
	onMount(report.onFirstDataRendered);
</script>
