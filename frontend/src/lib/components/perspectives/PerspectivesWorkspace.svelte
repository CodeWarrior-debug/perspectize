<script lang="ts">
	import { onDestroy } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import FilterIcon from '@lucide/svelte/icons/filter';
	import SearchIcon from '@lucide/svelte/icons/search';
	import SlidersHorizontalIcon from '@lucide/svelte/icons/sliders-horizontal';
	import { useAuthState } from '#lib/auth/useAuthState.js';
	import ContentDetailsModal from '#lib/components/ContentDetailsModal.svelte';
	import LazyLoadError from '#lib/components/LazyLoadError.svelte';
	import { Input, Popover, PopoverContent, PopoverTrigger, buttonVariants } from '#lib/components/shadcn/index.js';
	import { CONTENT_TYPES, descriptorFor } from '#lib/contentTypes/registry.js';
	import { useContentDetails } from '#lib/queries/content/useContentDetails.js';
	import type { ContentMetricsRow, PerspectivesPageRow } from '#lib/queries/metrics/index.js';
	import type { PerspectiveItem } from '#lib/queries/perspectives/index.js';
	import { useViewerPerspectives } from '#lib/queries/perspectives/viewerPerspectives.js';
	import { useMe } from '#lib/queries/users/useMe.svelte.js';
	import {
		parsePerspectivesUrl,
		serializePerspectivesUrl,
		type PerspectivesUrlState,
	} from '#lib/utils/perspectivesMetrics/urlState.js';
	import ContentMetricsView from './ContentMetricsView.svelte';
	import PerspectivesListView from './PerspectivesListView.svelte';

	const auth = useAuthState();
	const meCtx = useMe();

	const viewerId = $derived(meCtx.me?.id ?? null);
	const currentUserId = $derived(meCtx.me?.id ? Number(meCtx.me.id) : null);

	const urlState = $derived(parsePerspectivesUrl(page.url.search));
	const effectivePScope = $derived(urlState.pScope ?? (auth.userId !== null ? 'MINE' : 'PUBLIC'));

	let measuresOpen = $state(false);

	// Shared modals outside the grids
	let detailsContentId = $state<string | null>(null);
	const detailsQuery = useContentDetails(() => detailsContentId);
	const detailsContent = $derived(detailsQuery.data?.contentByID ?? null);

	let popoverOpen = $state(false);
	let popoverContentId = $state<number | null>(null);
	let popoverContentName = $state('');
	let popoverExistingPerspective = $state<PerspectiveItem | null>(null);

	const viewerPerspectives = useViewerPerspectives(() => currentUserId);
	const perspectivesByContentId = $derived(viewerPerspectives.byContent);

	function updateState(patch: Partial<PerspectivesUrlState>) {
		const next: PerspectivesUrlState = { ...urlState, ...patch };
		goto(serializePerspectivesUrl(next), { replace: true, reset: false });
	}

	// Debounced search input synced with URL
	let searchInput = $state('');
	let lastUrlQ = '';
	$effect(() => {
		const q = urlState.q;
		if (q !== lastUrlQ) {
			lastUrlQ = q;
			searchInput = q;
		}
	});

	let searchTimer: ReturnType<typeof setTimeout> | undefined;
	onDestroy(() => {
		clearTimeout(searchTimer);
	});

	function handleSearchInput(value: string) {
		searchInput = value;
		clearTimeout(searchTimer);
		searchTimer = setTimeout(() => {
			updateState({ q: value });
		}, 300);
	}

	function toggleContentType(type: string) {
		const has = urlState.types.includes(type);
		const next = has ? urlState.types.filter((t) => t !== type) : [...urlState.types, type];
		updateState({ types: next });
	}

	function handleDrillDown(target: ContentMetricsRow | string, maybeName?: string) {
		const contentId = typeof target === 'string' ? target : target.content.id;
		const contentName =
			typeof target === 'string'
				? (maybeName ?? null)
				: (target.content.displayTitle || target.content.name);
		updateState({ tab: 'perspectives', contentId, contentName });
	}

	function handleBackToContent() {
		updateState({ tab: 'content', contentId: null, contentName: null });
	}

	function handleOpenDetails(contentId: string) {
		detailsContentId = contentId;
	}

	function openOwnPerspectiveEditor(contentId: string, contentName: string, existing?: PerspectiveItem | null) {
		popoverContentId = Number(contentId);
		popoverContentName = contentName;
		popoverExistingPerspective = existing ?? perspectivesByContentId.get(contentId)?.[0] ?? null;
		popoverOpen = true;
	}

	function handleOpenContentPerspective(
		target: ContentMetricsRow | string,
		maybeName?: string,
		_minePerspectiveId?: string | null,
	) {
		const contentId = typeof target === 'string' ? target : target.content.id;
		const contentName =
			typeof target === 'string'
				? (maybeName ?? '')
				: (target.content.displayTitle || target.content.name);
		openOwnPerspectiveEditor(contentId, contentName);
	}

	function toPerspectiveItem(row: PerspectivesPageRow): PerspectiveItem {
		return {
			id: row.id,
			userID: row.userID,
			contentID: row.contentID,
			quality: row.quality,
			agreement: row.agreement,
			importance: row.importance,
			confidence: row.confidence,
			like: row.like,
			review: row.review,
			privacy: row.privacy,
			description: row.description,
			primaryPerspectiveID: null,
			relatedPerspectiveIDs: null,
			customFields: row.customFields,
			feelings: row.feelings,
			createdAt: row.createdAt,
			updatedAt: row.updatedAt,
		};
	}

	function handleOpenPerspectiveRow(row: PerspectivesPageRow) {
		const isOwn = currentUserId !== null && row.userID === String(currentUserId);
		if (isOwn && row.contentID) {
			const name = row.content?.displayTitle || row.content?.name || '';
			openOwnPerspectiveEditor(row.contentID, name, toPerspectiveItem(row));
			return;
		}
		if (row.contentID) {
			handleOpenDetails(row.contentID);
		}
	}

	function handleAddPerspectiveFromDetails(content: { id: string; name: string; displayTitle?: string | null }) {
		detailsContentId = null;
		openOwnPerspectiveEditor(content.id, content.displayTitle || content.name);
	}
</script>

<div class="flex flex-col h-full">
	<!-- Editorial Page Header matching Library -->
	<div class="w-full max-w-screen-xl mx-auto px-4 md:px-6 lg:px-8 py-4 shrink-0">
		<div class="flex flex-col gap-3">
			<div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
				<div>
					<h1 class="text-2xl font-semibold text-foreground">Perspectives</h1>
					<p class="text-sm text-muted-foreground mt-1">
						Compare ratings across content or scan individual perspectives.
					</p>
				</div>

				<!-- Segmented Tab + Scope Toggles -->
				<div class="flex flex-wrap items-center gap-2">
					<div
						role="tablist"
						aria-label="Perspectives view"
						class="inline-flex rounded-md border border-border bg-muted p-0.5"
					>
						<button
							type="button"
							role="tab"
							aria-selected={urlState.tab === 'content'}
							onclick={() => updateState({ tab: 'content', contentId: null, contentName: null })}
							class="px-3 py-1 text-xs sm:text-sm font-medium rounded-sm transition-colors {urlState.tab === 'content'
								? 'bg-background text-foreground shadow-xs'
								: 'text-muted-foreground hover:text-foreground'}"
						>
							By content
						</button>
						<button
							type="button"
							role="tab"
							aria-selected={urlState.tab === 'perspectives'}
							onclick={() => updateState({ tab: 'perspectives' })}
							class="px-3 py-1 text-xs sm:text-sm font-medium rounded-sm transition-colors {urlState.tab === 'perspectives'
								? 'bg-background text-foreground shadow-xs'
								: 'text-muted-foreground hover:text-foreground'}"
						>
							Perspectives
						</button>
					</div>

					<div
						role="group"
						aria-label="Scope"
						class="inline-flex rounded-md border border-border bg-muted p-0.5"
					>
						{#if urlState.tab === 'content'}
							<button
								type="button"
								aria-pressed={urlState.scope === 'EVERYONE'}
								onclick={() => updateState({ scope: 'EVERYONE' })}
								class="px-2.5 py-1 text-xs font-medium rounded-sm transition-colors {urlState.scope === 'EVERYONE'
									? 'bg-background text-foreground shadow-xs'
									: 'text-muted-foreground hover:text-foreground'}"
							>
								Everyone (public)
							</button>
							<button
								type="button"
								aria-pressed={urlState.scope === 'MINE'}
								onclick={() => updateState({ scope: 'MINE' })}
								class="px-2.5 py-1 text-xs font-medium rounded-sm transition-colors {urlState.scope === 'MINE'
									? 'bg-background text-foreground shadow-xs'
									: 'text-muted-foreground hover:text-foreground'}"
							>
								Mine
							</button>
						{:else}
							<button
								type="button"
								aria-pressed={effectivePScope === 'MINE'}
								onclick={() => updateState({ pScope: 'MINE' })}
								class="px-2.5 py-1 text-xs font-medium rounded-sm transition-colors {effectivePScope === 'MINE'
									? 'bg-background text-foreground shadow-xs'
									: 'text-muted-foreground hover:text-foreground'}"
							>
								Mine
							</button>
							<button
								type="button"
								aria-pressed={effectivePScope === 'PUBLIC'}
								onclick={() => updateState({ pScope: 'PUBLIC' })}
								class="px-2.5 py-1 text-xs font-medium rounded-sm transition-colors {effectivePScope === 'PUBLIC'
									? 'bg-background text-foreground shadow-xs'
									: 'text-muted-foreground hover:text-foreground'}"
							>
								Public
							</button>
						{/if}
					</div>
				</div>
			</div>

			<!-- Filter & Toolbar Row -->
			<div class="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2">
				<div class="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 sm:flex-1 min-w-0">
					<div class="relative w-full sm:w-64 md:w-80">
						<SearchIcon
							class="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground pointer-events-none"
						/>
						<Input
							type="text"
							placeholder={urlState.tab === 'content' ? 'Search content...' : 'Search perspectives...'}
							value={searchInput}
							oninput={(e) => handleSearchInput(e.currentTarget.value)}
							class="pl-9"
						/>
					</div>

					<!-- Content-type multi-select popover -->
					<Popover>
						<PopoverTrigger
							class="{buttonVariants({ variant: 'outline', size: 'sm' })} gap-1.5 {urlState.types.length > 0
								? 'border-primary text-foreground'
								: 'text-muted-foreground'}"
						>
							<FilterIcon class="size-3.5" />
							<span>Type</span>
							{#if urlState.types.length > 0}
								<span class="rounded-full bg-primary/15 text-primary px-1.5 py-0.2 text-[11px] font-medium">
									{urlState.types.length}
								</span>
							{/if}
						</PopoverTrigger>
						<PopoverContent align="start" class="w-56 p-2">
							<div class="flex items-center justify-between px-2 pb-1">
								<p class="text-xs font-medium text-muted-foreground">Content types</p>
								{#if urlState.types.length > 0}
									<button
										type="button"
										onclick={() => updateState({ types: [] })}
										class="text-xs text-primary hover:underline"
									>
										Clear
									</button>
								{/if}
							</div>
							{#each CONTENT_TYPES as contentType (contentType)}
								{@const desc = descriptorFor(contentType)}
								<label class="flex items-center gap-2 px-2 py-1.5 rounded-sm text-sm cursor-pointer hover:bg-accent">
									<input
										type="checkbox"
										checked={urlState.types.includes(contentType)}
										onchange={() => toggleContentType(contentType)}
										class="size-4 accent-primary"
									/>
									<span>{desc.label}</span>
								</label>
							{/each}
						</PopoverContent>
					</Popover>
				</div>

				{#if urlState.tab === 'content'}
					<div class="flex items-center gap-2">
						<button
							type="button"
							aria-pressed={urlState.unrated}
							onclick={() => updateState({ unrated: !urlState.unrated })}
							class="px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors {urlState.unrated
								? 'border-primary bg-primary text-primary-foreground'
								: 'border-input bg-background text-muted-foreground hover:text-foreground'}"
						>
							Include unrated
						</button>
						<button
							type="button"
							onclick={() => (measuresOpen = true)}
							class="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-input bg-background text-foreground hover:bg-accent"
						>
							<SlidersHorizontalIcon class="size-3.5" />
							<span>Measures</span>
						</button>
					</div>
				{/if}
			</div>
		</div>
	</div>

	<!-- Grid / Card Container -->
	<div class="flex-1 min-h-0 w-full max-w-screen-xl mx-auto px-4 md:px-6 lg:px-8 pb-4">
		<div class="border border-border rounded-lg shadow-sm overflow-hidden h-full flex flex-col bg-background">
			{#if urlState.tab === 'content'}
				<ContentMetricsView
					{urlState}
					{viewerId}
					onUpdateState={updateState}
					onDrillDown={handleDrillDown}
					onOpenDetails={handleOpenDetails}
					onOpenPerspective={handleOpenContentPerspective}
					{measuresOpen}
					onCloseMeasures={() => (measuresOpen = false)}
				/>
			{:else}
				<PerspectivesListView
					{urlState}
					effectiveScope={effectivePScope}
					{viewerId}
					{currentUserId}
					onUpdateState={updateState}
					onBackToContent={handleBackToContent}
					onOpenDetails={handleOpenDetails}
					onOpenPerspective={handleOpenPerspectiveRow}
				/>
			{/if}
		</div>
	</div>
</div>

<!-- Dynamically imported PerspectivePopover keeps CommentsEditor/Tiptap out of the first-load bundle -->
{#if popoverOpen && popoverContentId !== null}
	{#await import('#lib/components/PerspectivePopover.svelte') then { default: PerspectivePopover }}
		<PerspectivePopover
			contentId={popoverContentId}
			contentName={popoverContentName}
			existingPerspective={popoverExistingPerspective}
			userId={currentUserId ?? 0}
			bind:open={popoverOpen}
			onClose={() => {
				popoverOpen = false;
			}}
		/>
	{:catch}
		<LazyLoadError what="the perspective editor" floating />
	{/await}
{/if}

<ContentDetailsModal
	content={detailsContent}
	open={detailsContentId !== null && detailsContent !== null}
	onClose={() => (detailsContentId = null)}
	onAddPerspective={currentUserId !== null ? handleAddPerspectiveFromDetails : undefined}
/>
