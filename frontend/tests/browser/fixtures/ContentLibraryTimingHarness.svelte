<script lang="ts">
	import { QueryClientProvider } from '@tanstack/svelte-query';
	import ContentLibrary from '#lib/components/library/ContentLibrary.svelte';
	import { queryClient } from '#lib/queries/client.js';

	// ContentLibrary under the app's shared QueryClient (the one the route prefetch fills), so a
	// test can seed the list before mounting. 1212px matches the grid width the column minimums use.
</script>

<QueryClientProvider client={queryClient}>
	<div style="width: 1212px; height: 640px;">
		<ContentLibrary />
	</div>
</QueryClientProvider>
