<script lang="ts">
	/**
	 * The perspective editor's header: the phone sheet's grabber, the dialog title, the
	 * "About perspectives" hint and the item the perspective is about.
	 */
	import InfoIcon from '@lucide/svelte/icons/info';

	let {
		mobile = false,
		readOnly = false,
		dialogName,
		contentName,
		byline = null,
	}: {
		/** The phone sheet draws a grabber the centered dialog does not. */
		mobile?: boolean;
		readOnly?: boolean;
		/** What the dialog is for: Add perspective, Edit perspective, Perspective. */
		dialogName: string;
		contentName: string;
		/** Whose perspective it is, shown under the title when read-only. */
		byline?: string | null;
	} = $props();

	// Click or tap opens the hint: hover alone leaves it unreachable on a phone.
	let infoOpen = $state(false);
</script>

<div class="shrink-0 px-5 pt-4 pb-3 border-b border-border relative">
	{#if mobile}
		<!-- Grabber handle -->
		<div class="flex justify-center pb-2">
			<div class="w-9 h-1 rounded-full bg-foreground/20"></div>
		</div>
	{/if}
	<div class="flex items-center justify-center gap-2">
		<h2 class="text-lg font-semibold text-center tracking-tight">{dialogName}</h2>
		<div class={['relative group', readOnly && 'hidden']}>
			<button
				type="button"
				class="p-1 rounded-full text-muted-foreground hover:opacity-70 transition-opacity"
				aria-label="About perspectives"
				aria-expanded={infoOpen}
				onclick={() => (infoOpen = !infoOpen)}
			>
				<InfoIcon class="size-4" />
			</button>
			<!-- Hover for a pointer, click or tap for touch and keyboard: a hint nobody can
			     reach on a phone is not a hint. -->
			<div
				class="absolute left-1/2 -translate-x-1/2 top-full mt-2 px-3 py-2 rounded-lg shadow-xl text-xs w-56 text-center z-[100] bg-foreground text-background opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity"
				class:opacity-100={infoOpen}
			>
				Add as much or as little as you like
				<div class="absolute left-1/2 -translate-x-1/2 -top-1 w-2 h-2 rotate-45 bg-foreground"></div>
			</div>
		</div>
	</div>
	<p
		class="font-slot-cell text-[13px] font-serif text-muted-foreground text-center mt-0.5 line-clamp-1 max-w-full"
		title={contentName}
	>
		{contentName}
	</p>
	{#if readOnly && byline}
		<p class="text-xs text-muted-foreground text-center">{byline}</p>
	{/if}
</div>
