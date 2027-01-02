<script lang="ts">
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import XIcon from '@lucide/svelte/icons/x';
	import ContentBanner from '#lib/components/ContentBanner.svelte';
	import { useContentDetails } from '#lib/queries/content/useContentDetails.js';
	import { formatPublishDate } from '#lib/utils/formatting.js';
	import { perspectiveContentMeta } from './perspectiveRowRenderers.js';

	let {
		contentId,
		contentName,
		mine,
		onBack,
		onClear,
		onOpenDetails,
	}: {
		contentId: string;
		/** Shown until the content row arrives. */
		contentName: string | null;
		mine: boolean;
		onBack: () => void;
		onClear: () => void;
		onOpenDetails: (contentId: string) => void;
	} = $props();

	const details = useContentDetails(() => contentId);
	const content = $derived(details.data?.contentByID ?? null);
	const meta = $derived(
		content ? perspectiveContentMeta({ ...content, contentType: content.contentType ?? '' }) : null,
	);
	const detail = $derived(meta ? [...new Set([meta.typeLabel, meta.subline])].filter(Boolean).join(' · ') : undefined);
</script>

<div class="shrink-0 flex flex-col gap-2 px-3 py-2 bg-muted/60 border-b border-border text-xs sm:text-sm">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<div class="flex flex-wrap items-center gap-2 min-w-0">
			<button
				type="button"
				onclick={onBack}
				class="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-input bg-background text-foreground hover:bg-accent font-medium"
			>
				<ArrowLeftIcon class="size-3.5" />
				<span>Back to Ratings Rollup by Item</span>
			</button>
			<span class="text-muted-foreground">Showing {mine ? 'your' : 'public'} perspectives on</span>
		</div>
		<button
			type="button"
			onclick={onClear}
			class="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs text-muted-foreground hover:text-foreground hover:bg-accent"
		>
			<XIcon class="size-3.5" />
			<span>Clear filter</span>
		</button>
	</div>
	<div class="bg-background rounded-lg">
		<ContentBanner
			content={content ?? { id: contentId, name: contentName ?? 'Selected item', url: null, contentType: 'CLAIM' }}
			{detail}
			trailing={content?.publishedAt ? formatPublishDate(content.publishedAt) : null}
			onOpen={() => onOpenDetails(contentId)}
		/>
	</div>
</div>
