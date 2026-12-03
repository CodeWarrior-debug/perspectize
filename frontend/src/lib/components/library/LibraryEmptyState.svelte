<script lang="ts">
	import { libraryEmptyState } from './libraryEmptyState.js';

	let {
		loading,
		isError,
		displayedCount,
		hasActiveFilters,
		hasSearch,
		onClearFilters,
	}: {
		loading: boolean;
		isError: boolean;
		displayedCount: number;
		hasActiveFilters: boolean;
		hasSearch: boolean;
		onClearFilters: () => void;
	} = $props();

	const emptyState = $derived(libraryEmptyState({ loading, isError, displayedCount, hasActiveFilters, hasSearch }));
</script>

{#if emptyState === 'filtered' || emptyState === 'searchAndFilters'}
	<div class="py-12 px-4 text-center">
		<p class="text-muted-foreground mb-1">
			{emptyState === 'filtered' ? 'No results match your filters' : 'No results match your search and filters'}
		</p>
		<p class="text-xs text-muted-foreground/70 mb-4">
			{emptyState === 'filtered'
				? 'Try adjusting or clearing your filters'
				: 'Try adjusting your search or clearing your filters'}
		</p>
		<button
			type="button"
			onclick={onClearFilters}
			class="px-4 py-2 text-sm font-medium border border-input rounded-md bg-background hover:bg-accent"
		>
			Clear filters
		</button>
	</div>
{:else if emptyState === 'search'}
	<div class="py-12 px-4 text-center">
		<p class="text-muted-foreground mb-1">No results match your search</p>
		<p class="text-xs text-muted-foreground/70">Try a different search</p>
	</div>
{:else if emptyState === 'empty'}
	<div class="py-12 px-4 text-center text-muted-foreground">No content yet</div>
{/if}
