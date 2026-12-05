<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import LazyLoadError from '#lib/components/LazyLoadError.svelte';
	import { useMe } from '#lib/queries/users/useMe.svelte.js';
	import { useViewerPerspectives } from '#lib/queries/perspectives/viewerPerspectives.js';
	import { useContentDetails } from '#lib/queries/content/useContentDetails.js';
	import { ADD_PERSPECTIVE_PARAM } from '#lib/utils/contentLinks.js';

	// Opens the perspective editor for `?perspective=<id>` (the "Add your perspective" link after
	// saving on /add). The item is fetched by id, so it opens even when it is not on the loaded page.
	let linkedId = $state<string | null>(null);
	let open = $state(false);

	// Read once, then strip the param so a refresh or a later grid URL update does not reopen it.
	$effect(() => {
		const id = page.url.searchParams.get(ADD_PERSPECTIVE_PARAM);
		if (!id) return;
		linkedId = id;
		open = true;
		const params = new URLSearchParams(page.url.search);
		params.delete(ADD_PERSPECTIVE_PARAM);
		const search = params.toString();
		goto(search ? `?${search}` : page.url.pathname, { replace: true, reset: false });
	});

	const meCtx = useMe();
	const userId = $derived(meCtx.me ? parseInt(meCtx.me.id, 10) : null);
	const perspectives = useViewerPerspectives(() => userId);
	const details = useContentDetails(
		() => linkedId,
		() => linkedId !== null,
	);
	const item = $derived(details.data?.contentByID ?? null);
	// Edit mode when the viewer already has a perspective on the item, as the grid does.
	const existing = $derived(linkedId !== null ? (perspectives.byContent.get(linkedId)?.[0] ?? null) : null);
</script>

{#if open && item && userId !== null}
	{#await import('#lib/components/PerspectivePopover.svelte') then { default: PerspectivePopover }}
		<PerspectivePopover
			contentId={parseInt(item.id, 10)}
			contentName={item.name}
			existingPerspective={existing}
			{userId}
			bind:open
			onClose={() => {
				open = false;
			}}
		/>
	{:catch}
		<LazyLoadError what="the perspective editor" floating />
	{/await}
{/if}
