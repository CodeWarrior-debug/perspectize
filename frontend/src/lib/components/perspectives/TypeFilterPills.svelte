<script lang="ts">
	import { CONTENT_TYPES, descriptorFor } from '#lib/contentTypes/registry.js';

	let { selected, onToggle }: { selected: readonly string[]; onToggle: (type: string) => void } = $props();
</script>

<div role="group" aria-label="Content types" class="flex flex-wrap items-center gap-1.5">
	{#each CONTENT_TYPES as type (type)}
		<button
			type="button"
			aria-pressed={selected.includes(type)}
			onclick={() => onToggle(type)}
			class="whitespace-nowrap px-2.5 py-1 text-xs rounded-full border transition-colors cursor-pointer {selected.includes(
				type,
			)
				? 'border-primary bg-primary text-primary-foreground'
				: 'border-border text-muted-foreground hover:text-foreground hover:bg-muted'}"
		>
			{descriptorFor(type).label}
		</button>
	{/each}
</div>
