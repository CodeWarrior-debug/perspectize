<script lang="ts">
	import type { WebPagePreview, WebPageRole } from '#lib/queries/content/index.js';
	import { libraryContentHref } from '#lib/utils/contentLinks.js';
	import { webPageReadNotice } from '#lib/utils/webPage.js';
	import WebPageRolesPicker from './WebPageRolesPicker.svelte';
	import FolderIcon from '@lucide/svelte/icons/folder';
	import GlobeIcon from '@lucide/svelte/icons/globe';

	let {
		url,
		kind = 'WEB_PAGE',
		preview,
		loading,
		failed,
		roles,
		onRolesChange,
		disabled = false,
	}: {
		/** The pasted link (or site root for a website), shown as the title when the page gave none. */
		url: string;
		/** Websites have no publish date or webpage roles, and show a folder glyph instead of a globe. */
		kind?: 'WEB_PAGE' | 'WEBSITE';
		preview: WebPagePreview | null;
		/** The preview is being read (also covers the debounce before the request). */
		loading: boolean;
		/** The preview request itself failed (network or server). Save still works. */
		failed: boolean;
		roles: WebPageRole[];
		onRolesChange: (roles: WebPageRole[]) => void;
		disabled?: boolean;
	} = $props();

	// The image URL that failed to load. Keyed by URL, so a new preview gets its own attempt.
	let failedImage = $state<string | null>(null);

	const isWebsite = $derived(kind === 'WEBSITE');
	const alreadySavedId = $derived(preview?.alreadyExistsContentId ?? null);
	const notice = $derived(
		failed ? "Couldn't load a preview. You can still save the link." : webPageReadNotice(preview?.fetch),
	);
	const title = $derived(preview?.title ?? preview?.domain ?? url);
	const site = $derived(preview?.siteName ?? preview?.domain ?? null);
	const showImage = $derived(!!preview?.imageUrl && failedImage !== preview.imageUrl);
</script>

<div class="border-border space-y-3 rounded-md border p-3 text-sm" data-testid="webpage-preview">
	{#if loading}
		<p class="text-muted-foreground">{isWebsite ? 'Reading the site…' : 'Reading the page…'}</p>
	{:else if preview}
		<div class="flex gap-3">
			{#if showImage}
				<img
					src={preview.imageUrl}
					alt=""
					referrerpolicy="no-referrer"
					loading="lazy"
					class="h-16 w-24 shrink-0 rounded object-cover"
					onerror={() => (failedImage = preview.imageUrl)}
				/>
			{:else}
				<div data-testid="webpage-glyph" class="bg-muted flex h-16 w-24 shrink-0 items-center justify-center rounded">
					{#if isWebsite}
						<FolderIcon class="text-muted-foreground size-6" />
					{:else}
						<GlobeIcon class="text-muted-foreground size-6" />
					{/if}
				</div>
			{/if}
			<div class="min-w-0 space-y-1">
				<p class="break-words font-medium">{title}</p>
				{#if site}
					<p class="text-muted-foreground">{site}</p>
				{/if}
				{#if preview.author}
					<p>By {preview.author}</p>
				{/if}
				{#if !isWebsite && preview.publishedAt}
					<p class="text-muted-foreground">Published {preview.publishedAt}</p>
				{/if}
			</div>
		</div>
		{#if preview.description}
			<p class="line-clamp-3">{preview.description}</p>
		{/if}
	{/if}

	{#if notice}
		<p role="status" class="text-muted-foreground">{notice}</p>
	{/if}

	{#if alreadySavedId}
		<p>
			Already saved — <a class="underline" href={libraryContentHref(alreadySavedId)}>open it</a>
		</p>
	{:else if !isWebsite}
		<WebPageRolesPicker {roles} onChange={onRolesChange} {disabled} />
	{/if}
</div>
