<script lang="ts">
	import { libraryEmptyState } from './libraryEmptyState.js';

	let {
		loading,
		isError,
		displayedCount,
		hasActiveFilters,
		onClearFilters,
	}: {
		loading: boolean;
		isError: boolean;
		displayedCount: number;
		hasActiveFilters: boolean;
		onClearFilters: () => void;
	} = $props();

	const emptyState = $derived(libraryEmptyState({ loading, isError, displayedCount, hasActiveFilters }));
</script>

{#if emptyState === 'filtered'}
	<div class="py-12 px-4 text-center">
		<p class="text-muted-foreground mb-1">No results match your filters</p>
		<p class="text-xs text-muted-foreground/70 mb-4">Try adjusting or clearing your filters</p>
		<button
			type="button"
			onclick={onClearFilters}
			class="px-4 py-2 text-sm font-medium border border-input rounded-md bg-background hover:bg-accent"
		>
			Clear filters
		</button>
	</div>
{:else if emptyState === 'empty'}
	<div class="py-12 px-4 text-center text-muted-foreground">No content yet</div>
{/if}
