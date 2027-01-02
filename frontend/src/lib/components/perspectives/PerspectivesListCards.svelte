<script lang="ts">
	import LockIcon from '@lucide/svelte/icons/lock';
	import type { PerspectivesPageRow } from '#lib/queries/metrics/index.js';
	import { formatDateCompact, formatDateTime, EMPTY_VALUE } from '#lib/utils/formatting.js';
	import {
		DEFAULT_METRIC_COLUMNS,
		formatRating,
		getMetricDefinition,
		type PerspectiveMetric,
	} from '#lib/utils/perspectivesMetrics/registry.js';
	import { getRowMetricValue, perspectiveContentMeta, stripHtmlToText } from './perspectiveRowRenderers.js';

	let {
		rows,
		currentUserId,
		extraMetrics = [],
		onOpenDetails,
		onOpenPerspective,
	}: {
		rows: PerspectivesPageRow[];
		currentUserId: number | null;
		extraMetrics?: readonly PerspectiveMetric[];
		onOpenDetails: (contentId: string) => void;
		onOpenPerspective: (row: PerspectivesPageRow) => void;
	} = $props();

	const metricList = $derived<PerspectiveMetric[]>([...DEFAULT_METRIC_COLUMNS, ...extraMetrics]);

	function handleCardKeydown(e: KeyboardEvent, row: PerspectivesPageRow) {
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			onOpenPerspective(row);
		}
	}
</script>

<div data-testid="perspectives-card-list" class="flex flex-col gap-2.5 px-2 pt-2 pb-20">
	{#each rows as row (row.id)}
		{@const meta = perspectiveContentMeta(row.content)}
		{@const isOwn = currentUserId !== null && row.userID === String(currentUserId)}
		{@const excerpt = stripHtmlToText(row.review ?? row.description)}
		{@const feelings = row.feelings ?? []}

		<!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
		<div
			role="button"
			tabindex="0"
			onclick={() => onOpenPerspective(row)}
			onkeydown={(e) => handleCardKeydown(e, row)}
			class="flex flex-col gap-2 rounded-lg border border-border bg-card p-3 text-left transition-colors hover:bg-accent/40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
		>
			<!-- Top row: type badge, content title, owner, compact updated date -->
			<div class="flex items-start justify-between gap-2">
				<div class="min-w-0 flex-1">
					<div class="flex items-center gap-1.5 min-w-0">
						<span
							class="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground"
						>
							{meta.typeLabel}
						</span>
						{#if row.contentID}
							<button
								type="button"
								onclick={(e) => {
									e.stopPropagation();
									onOpenDetails(row.contentID!);
								}}
								class="min-w-0 truncate text-left font-serif font-slot-cell text-sm font-medium text-foreground hover:underline decoration-primary/40"
							>
								{meta.title}
							</button>
						{:else}
							<span class="min-w-0 truncate text-sm font-medium text-muted-foreground">{meta.title}</span>
						{/if}
					</div>
					{#if meta.subline}
						<div class="mt-0.5 truncate text-xs text-muted-foreground">{meta.subline}</div>
					{/if}
				</div>

				<div class="flex shrink-0 items-center gap-1.5 text-xs">
					{#if isOwn}
						<span class="bg-primary/15 text-primary rounded-full px-2 py-0.5 text-xs font-medium">you</span>
					{:else}
						<span class="text-muted-foreground truncate max-w-24">{row.user?.username ?? 'Member'}</span>
					{/if}
					{#if row.privacy === 'PRIVATE'}
						<span
							class="inline-flex items-center gap-0.5 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
							title="Private perspective"
						>
							<LockIcon class="size-3" />
							<span class="sr-only">Private</span>
						</span>
					{/if}
					<span class="text-muted-foreground tabular-nums" title={formatDateTime(row.updatedAt)}>
						{formatDateCompact(row.updatedAt)}
					</span>
				</div>
			</div>

			<!-- Excerpt -->
			{#if excerpt}
				<p class="font-serif font-slot-cell text-sm text-foreground line-clamp-3">
					{excerpt}
				</p>
			{/if}

			<!-- Ratings strip + feelings -->
			<div class="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-border/60 text-xs">
				<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
					{#each metricList as metric (metric)}
						{@const def = getMetricDefinition(metric)}
						{@const extraIdx = extraMetrics.indexOf(metric)}
						{@const val = getRowMetricValue(row, metric, extraIdx >= 0 ? extraIdx : undefined)}
						<span class="inline-flex items-center gap-1">
							<span class="text-muted-foreground">{def?.label ?? metric}</span>
							{#if val != null && Number.isFinite(val)}
								<span class="tabular-nums font-medium text-foreground">{formatRating(val)}</span>
							{:else}
								<span class="text-muted-foreground">{EMPTY_VALUE}</span>
							{/if}
						</span>
					{/each}
				</div>

				{#if feelings.length > 0}
					<div class="flex items-center gap-1">
						{#each feelings.slice(0, 4) as feeling, i (i)}
							<span
								class="text-sm leading-none"
								title={`${feeling.label ?? feeling.emoji} · ${formatRating(feeling.intensity)}`}
							>
								{feeling.emoji}
							</span>
						{/each}
						{#if feelings.length > 4}
							<span class="text-[11px] text-muted-foreground tabular-nums">+{feelings.length - 4}</span>
						{/if}
					</div>
				{/if}
			</div>
		</div>
	{/each}
</div>
