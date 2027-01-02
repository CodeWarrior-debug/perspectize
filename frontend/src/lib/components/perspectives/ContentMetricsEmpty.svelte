<script lang="ts">
	let {
		filtered,
		unrated,
		onIncludeUnrated,
		onClearFilters,
	}: {
		filtered: boolean;
		unrated: boolean;
		onIncludeUnrated: () => void;
		onClearFilters: () => void;
	} = $props();
</script>

<div class="flex-1 flex items-center justify-center px-4 py-12 text-center">
	<div class="max-w-md space-y-3">
		<p class="text-sm font-medium text-foreground">
			{filtered ? 'No matching content found' : 'No rated content yet'}
		</p>
		<p class="text-xs text-muted-foreground">
			{unrated
				? 'Try adjusting or clearing your search and filters.'
				: 'Only content with at least one rating is shown by default.'}
		</p>
		<div class="flex flex-wrap items-center justify-center gap-2 pt-1">
			{#if !unrated}
				<button
					type="button"
					onclick={onIncludeUnrated}
					class="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 cursor-pointer"
				>
					Include unrated content
				</button>
			{/if}
			{#if filtered}
				<button
					type="button"
					onclick={onClearFilters}
					class="rounded-md border border-input bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent cursor-pointer"
				>
					Clear filters
				</button>
			{/if}
		</div>
	</div>
</div>
