<script lang="ts">
	import { libraryItemCellRenderer, type LibraryItemCellRendererParams } from '#lib/utils/libraryItemCellRenderer.js';

	let {
		content,
		detail,
		trailing,
		picture = true,
		href,
		onOpen,
	}: {
		content: NonNullable<LibraryItemCellRendererParams['data']>;
		detail?: string;
		trailing?: string | null;
		picture?: boolean;
		/** Makes the banner a link to the source. */
		href?: string | null;
		/** Makes the banner a button, e.g. to open details. */
		onOpen?: () => void;
	} = $props();

	const boxClass =
		'flex w-full items-center justify-between gap-3 rounded-lg border border-border px-3.5 py-2.5 text-left';
	const activeClass = `${boxClass} hover:bg-primary/[0.06] cursor-pointer`;

	/** The Library's picture for this item; clicks fall through to the banner. */
	function libraryThumb(node: HTMLElement, item: typeof content) {
		const show = (data: typeof content) => {
			const cell = libraryItemCellRenderer({ data });
			const thumb = typeof cell === 'string' ? null : cell.querySelector('[data-testid="item-thumb"]');
			node.replaceChildren(...(thumb ? [thumb] : []));
		};
		show(item);
		return { update: show };
	}
</script>

{#snippet inner()}
	<span class="flex min-w-0 items-center gap-2.5">
		{#if picture}
			<span class="pointer-events-none flex-none empty:hidden" use:libraryThumb={content}></span>
		{/if}
		<span class="min-w-0">
			<span class="block truncate text-[13px] font-medium text-foreground">{content.displayTitle || content.name}</span>
			{#if detail}
				<span class="block truncate text-[12px] text-muted-foreground">{detail}</span>
			{/if}
		</span>
	</span>
	{#if trailing}
		<span class="flex-none text-[12px] text-muted-foreground">{trailing}</span>
	{/if}
{/snippet}

{#if href}
	<a {href} target="_blank" rel="noopener noreferrer" class={activeClass}>{@render inner()}</a>
{:else if onOpen}
	<button type="button" onclick={onOpen} class={activeClass}>{@render inner()}</button>
{:else}
	<div class={boxClass}>{@render inner()}</div>
{/if}
