<script lang="ts">
	import { onDestroy } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import SearchIcon from '@lucide/svelte/icons/search';
	import SlidersHorizontalIcon from '@lucide/svelte/icons/sliders-horizontal';
	import { toast } from 'svelte-sonner';
	import { useAuthState } from '#lib/auth/useAuthState.js';
	import ContentDetailsModal from '#lib/components/ContentDetailsModal.svelte';
	import LazyLoadError from '#lib/components/LazyLoadError.svelte';
	import SearchScopePicker from '#lib/components/SearchScopePicker.svelte';
	import TypePills from '#lib/components/TypePills.svelte';
	import { searchScopesFor } from '#lib/utils/gridUrlState.js';
	import { Input } from '#lib/components/shadcn/index.js';
	import { useContentDetails } from '#lib/queries/content/useContentDetails.js';
	import type { ContentMetricsRow, PerspectivesPageRow } from '#lib/queries/metrics/index.js';
	import type { PerspectiveItem } from '#lib/queries/perspectives/index.js';
	import { useFetchPerspective } from '#lib/queries/perspectives/useFetchPerspective.js';
	import { useViewerPerspectives } from '#lib/queries/perspectives/viewerPerspectives.js';
	import { useMe } from '#lib/queries/users/useMe.svelte.js';
	import {
		BACK_TO_CONTENT_PATCH,
		drillDownPatch,
		parsePerspectivesUrl,
		serializePerspectivesUrl,
		typeFilters,
		type PerspectivesUrlState,
	} from '#lib/utils/perspectivesMetrics/urlState.js';
	import ContentMetricsView from './ContentMetricsView.svelte';
	import PerspectivesListView from './PerspectivesListView.svelte';
	import { perspectiveContentMeta } from './perspectiveRowRenderers.js';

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

	/** Set while showing someone's perspective locked; `popoverExistingPerspective` holds its values. */
	let popoverByline = $state<string | null>(null);

	const viewerPerspectives = useViewerPerspectives(() => currentUserId);
	const perspectivesByContentId = $derived(viewerPerspectives.byContent);
	const fetchPerspective = useFetchPerspective();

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

	const showOnlyType = (value: string) => updateState({ types: [value.toUpperCase()] });

	function handleDrillDown(row: ContentMetricsRow) {
		clearTimeout(searchTimer);
		updateState(drillDownPatch(row, urlState.scope));
	}

	function handleBackToContent() {
		updateState(BACK_TO_CONTENT_PATCH);
	}

	function handleOpenDetails(contentId: string) {
		detailsContentId = contentId;
	}

	/** Bumped on every open, so a slow lookup for an earlier click cannot open over a later one. */
	let editorOpenId = 0;

	function showEditor(contentId: string, contentName: string, existing: PerspectiveItem | null) {
		popoverContentId = Number(contentId);
		popoverContentName = contentName;
		popoverExistingPerspective = existing;
		popoverByline = null;
		popoverOpen = true;
	}

	function openOwnPerspectiveEditor(contentId: string, contentName: string, existing?: PerspectiveItem | null) {
		editorOpenId += 1;
		showEditor(contentId, contentName, existing ?? perspectivesByContentId.get(contentId)?.[0] ?? null);
	}

	/**
	 * Opens on the perspective the server names. It can be older than the viewer's listed page, so
	 * the editor waits for the row: a blank create form would fail the save as a duplicate.
	 */
	async function openMinePerspective(contentId: string, contentName: string, minePerspectiveId: string) {
		editorOpenId += 1;
		const openId = editorOpenId;
		const listed = perspectivesByContentId.get(contentId)?.find((p) => p.id === minePerspectiveId);
		if (listed) {
			showEditor(contentId, contentName, listed);
			return;
		}
		try {
			const fetched = await fetchPerspective(minePerspectiveId);
			if (openId !== editorOpenId) return;
			if (fetched) showEditor(contentId, contentName, fetched);
			else toast.error("Couldn't open that perspective");
		} catch {
			if (openId === editorOpenId) toast.error("Couldn't open that perspective");
		}
	}

	function handleOpenContentPerspective(contentId: string, contentName: string, minePerspectiveId: string | null) {
		if (minePerspectiveId) void openMinePerspective(contentId, contentName, minePerspectiveId);
		else openOwnPerspectiveEditor(contentId, contentName);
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
		editorOpenId += 1;
		popoverContentId = Number(row.contentID ?? 0);
		popoverContentName = perspectiveContentMeta(row.content).title;
		popoverExistingPerspective = toPerspectiveItem(row);
		popoverByline = row.user?.username ?? 'Member';
		popoverOpen = true;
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
					<p class="text-sm text-muted-foreground mt-1">Ratings rolled up by item, or every rating broken out.</p>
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
							onclick={handleBackToContent}
							class="px-3 py-1 text-xs sm:text-sm font-medium rounded-sm transition-colors {urlState.tab === 'content'
								? 'bg-background text-foreground shadow-xs'
								: 'text-muted-foreground hover:text-foreground'}"
						>
							Ratings Rollup by Item
						</button>
						<button
							type="button"
							role="tab"
							aria-selected={urlState.tab === 'perspectives'}
							onclick={() => updateState({ tab: 'perspectives' })}
							class="px-3 py-1 text-xs sm:text-sm font-medium rounded-sm transition-colors {urlState.tab ===
							'perspectives'
								? 'bg-background text-foreground shadow-xs'
								: 'text-muted-foreground hover:text-foreground'}"
						>
							Every Rating Breakout
						</button>
					</div>

					<div role="group" aria-label="Scope" class="inline-flex rounded-md border border-border bg-muted p-0.5">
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
							placeholder={urlState.tab === 'content' ? 'Search content...' : 'Search reviews and titles...'}
							value={searchInput}
							oninput={(e) => handleSearchInput(e.currentTarget.value)}
							class="pl-9"
						/>
					</div>
					{#if urlState.tab === 'content'}
						<SearchScopePicker
							selected={urlState.qFields}
							available={searchScopesFor(typeFilters(urlState.types))}
							onChange={(qFields) => updateState({ qFields })}
						/>
					{/if}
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

			{#if urlState.tab === 'content' || !urlState.contentId}
				<TypePills filters={typeFilters(urlState.types)} onSelect={showOnlyType} />
			{/if}
		</div>
	</div>

	<!-- The rollup's column callout moves itself here, above the card's top-right corner. -->
	<div
		id="activity-callout-slot"
		class="w-full max-w-screen-xl mx-auto px-4 md:px-6 lg:px-8 flex justify-end empty:hidden"
	></div>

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
					onOpenMeasures={() => (measuresOpen = true)}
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
			readOnly={popoverByline !== null}
			byline={popoverByline ?? undefined}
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
