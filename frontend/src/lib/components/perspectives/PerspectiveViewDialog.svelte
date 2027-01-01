<script lang="ts">
	/** Read-only view of one perspective: its ratings, feelings and everything its author wrote. */
	import LockIcon from '@lucide/svelte/icons/lock';
	import SafeHtml from '#lib/components/SafeHtml.svelte';
	import { Dialog, DialogContent, DialogHeader, DialogTitle } from '#lib/components/shadcn/index.js';
	import type { PerspectivesPageRow } from '#lib/queries/metrics/index.js';
	import { getFieldLabel, STANDARD_DIMENSIONS } from '#lib/utils/comparePerspectives.js';
	import { EMPTY_VALUE, formatDateCompact } from '#lib/utils/formatting.js';
	import { formatRating } from '#lib/utils/perspectivesMetrics/registry.js';
	import { hasReviewContent } from '#lib/utils/reviewContent.js';
	import { perspectiveContentMeta } from './perspectiveRowRenderers.js';

	let {
		row,
		onClose,
		onOpenDetails,
	}: {
		row: PerspectivesPageRow | null;
		onClose: () => void;
		onOpenDetails: (contentId: string) => void;
	} = $props();

	const title = $derived(perspectiveContentMeta(row?.content).title);

	function ratings(r: PerspectivesPageRow) {
		const standard = STANDARD_DIMENSIONS.map((d) => ({
			key: d.key,
			label: d.label,
			value: r[d.key as 'quality' | 'agreement' | 'importance' | 'confidence'],
		}));
		const custom = Object.entries(r.customFields ?? {}).flatMap(([key, value]) =>
			typeof value === 'number' ? [{ key, label: getFieldLabel(key), value }] : [],
		);
		return [...standard, ...custom];
	}

	const LIKES: Record<string, string> = { THUMBS_UP: '👍 Thumbs up', THUMBS_DOWN: '👎 Thumbs down' };
</script>

<Dialog
	open={row !== null}
	onOpenChange={(open) => {
		if (!open) onClose();
	}}
>
	{#if row}
		<DialogContent class="max-h-[85vh] overflow-y-auto sm:max-w-[560px]">
			<DialogHeader>
				<DialogTitle>Perspective</DialogTitle>
			</DialogHeader>

			<div class="flex flex-col gap-1">
				{#if row.contentID}
					<button
						type="button"
						onclick={() => {
							const id = row.contentID!;
							onClose();
							onOpenDetails(id);
						}}
						class="text-left font-serif font-slot-cell text-sm font-medium text-foreground hover:underline"
					>
						{title}
					</button>
				{:else}
					<span class="text-sm font-medium text-muted-foreground">{title}</span>
				{/if}
				<div class="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
					<span>{row.user?.username ?? 'Member'}</span>
					<span>· {formatDateCompact(row.updatedAt)}</span>
					{#if row.privacy === 'PRIVATE'}
						<span class="inline-flex items-center gap-1"><LockIcon class="size-3" aria-hidden="true" />Private</span>
					{/if}
					{#if row.like && LIKES[row.like]}
						<span>· {LIKES[row.like]}</span>
					{/if}
				</div>
			</div>

			<dl class="grid grid-cols-2 gap-x-6 gap-y-1.5 border-y border-border py-3 text-sm">
				{#each ratings(row) as rating (rating.key)}
					<div class="flex items-center justify-between gap-2">
						<dt class="text-muted-foreground">{rating.label}</dt>
						<dd class="tabular-nums font-medium text-foreground">
							{rating.value == null ? EMPTY_VALUE : formatRating(rating.value)}
						</dd>
					</div>
				{/each}
			</dl>

			{#if row.feelings?.length}
				<div class="flex flex-wrap gap-1.5">
					{#each row.feelings as f, i (i)}
						<span class="rounded-full border border-border px-2 py-0.5 text-xs">
							{f.emoji}
							{f.label ?? ''} · {formatRating(f.intensity)}
						</span>
					{/each}
				</div>
			{/if}

			<div class="font-slot-longform font-serif text-sm leading-relaxed text-foreground">
				{#if hasReviewContent(row.review ?? '')}
					<SafeHtml html={row.review!} />
				{/if}
				{#if row.description}
					<p class="whitespace-pre-wrap">{row.description}</p>
				{/if}
				{#if !hasReviewContent(row.review ?? '') && !row.description}
					<p class="text-muted-foreground">No written review.</p>
				{/if}
			</div>
		</DialogContent>
	{/if}
</Dialog>
