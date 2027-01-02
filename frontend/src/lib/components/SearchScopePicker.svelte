<script lang="ts">
	import { Popover, PopoverContent, PopoverTrigger, buttonVariants } from '#lib/components/shadcn/index.js';
	import SlidersHorizontalIcon from '@lucide/svelte/icons/sliders-horizontal';
	import type { SearchScopeKey } from '#lib/utils/gridUrlState.js';

	let {
		selected,
		available,
		onChange,
	}: {
		selected: readonly SearchScopeKey[];
		available: readonly SearchScopeKey[];
		onChange: (next: SearchScopeKey[]) => void;
	} = $props();

	const SCOPE_LABELS: Record<SearchScopeKey, string> = {
		title: 'Title',
		desc: 'Description',
		channel: 'Channel',
		tags: 'Tags',
		cast: 'Cast',
		director: 'Director',
	};

	function toggle(scope: SearchScopeKey) {
		const isSelected = selected.includes(scope);
		// At least one field stays selected.
		if (isSelected && selected.length === 1) return;
		onChange(isSelected ? selected.filter((s) => s !== scope) : [...selected, scope]);
	}

	const summary = $derived(
		selected.length === available.length ? 'All fields' : selected.map((s) => SCOPE_LABELS[s]).join(', '),
	);
</script>

<Popover>
	<PopoverTrigger
		class={buttonVariants({ variant: 'outline', size: 'icon' })}
		aria-label="Choose which fields to search ({summary})"
		title="Search fields: {summary}"
	>
		<SlidersHorizontalIcon class="size-4" />
	</PopoverTrigger>
	<PopoverContent align="end" class="w-56 p-2">
		<p class="text-xs font-medium text-muted-foreground px-2 pb-1">Search in</p>
		{#each available as scope (scope)}
			<label class="flex items-center gap-2 px-2 py-1.5 rounded-sm text-sm cursor-pointer hover:bg-accent">
				<input
					type="checkbox"
					checked={selected.includes(scope)}
					onchange={() => toggle(scope)}
					class="size-4 accent-primary"
				/>
				{SCOPE_LABELS[scope]}
			</label>
		{/each}
	</PopoverContent>
</Popover>
