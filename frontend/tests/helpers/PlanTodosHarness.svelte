<script lang="ts">
	import { untrack } from 'svelte';
	import { setQueryClientContext, type QueryClient } from '@tanstack/svelte-query';
	import type { GridApi } from '@ag-grid-community/core';
	import { usePlanTodos } from '#lib/queries/userTodos/usePlanTodos.svelte.js';

	let {
		queryClient,
		api,
		viewerId,
		shown = true,
	}: { queryClient: QueryClient; api: GridApi; viewerId: number | null; shown?: boolean } = $props();
	setQueryClientContext(untrack(() => queryClient));
	const rows = [{ id: 2 }, { id: 4 }];
	const plan = usePlanTodos(
		() => ({ api, rows, shown, mode: 'all' }),
		() => viewerId,
	);
</script>

<button onclick={plan.modelUpdated}>Update model</button>
<button onclick={plan.retrySpreadsheetRows}>Retry loading plan data</button>
<output>{plan.spreadsheetReady ? 'Ready' : 'Waiting'}</output>
