<script lang="ts">
	import TypeGlyph from '#lib/components/contentTypes/TypeGlyph.svelte';
	import { website } from '#lib/contentTypes/descriptors/website.js';
	import type { WebPageListMeta } from '#lib/queries/content/index.js';
	import { webImageCandidates } from '#lib/utils/webPage.js';

	// A website's picture, filling its parent: preview image, else the site's icon, else the folder glyph.
	let { row }: { row: { url: string | null; webPage?: WebPageListMeta | null } } = $props();

	let failed = $state<string[]>([]);
	const current = $derived(webImageCandidates(row.url, row.webPage).find((c) => !failed.includes(c.src)));
</script>

<div class="flex h-full w-full items-center justify-center text-primary">
	{#if current}
		{#key current.src}
			<img
				src={current.src}
				alt=""
				referrerpolicy="no-referrer"
				class={current.isIcon ? 'size-8 object-contain' : 'h-full w-full object-cover'}
				onerror={() => failed.push(current.src)}
			/>
		{/key}
	{:else}
		<TypeGlyph icon={website.icon} class="size-8" />
	{/if}
</div>
