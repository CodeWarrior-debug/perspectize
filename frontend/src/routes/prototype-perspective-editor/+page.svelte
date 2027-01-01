<script lang="ts">
	/**
	 * PROTOTYPE route (throwaway): three structures for the perspective editor, switchable
	 * in place so they can be compared on the same data at the same size.
	 *
	 * A: sections that collapse, with state-at-a-glance headers.
	 * B: split view — a labelled nav rail (desktop) / segmented control (phone), one panel at a time.
	 * C: steps — a quick take first, the rest behind "Add detail".
	 *
	 * Query: ?v=A|B|C &mode=empty|filled &frame=desktop|phone
	 */
	import { onMount } from 'svelte';
	import { browser } from '$app/env';
	import PerspectiveEditorA from '#lib/components/prototypes/PerspectiveEditorA.svelte';
	import PerspectiveEditorB from '#lib/components/prototypes/PerspectiveEditorB.svelte';
	import PerspectiveEditorC from '#lib/components/prototypes/PerspectiveEditorC.svelte';

	const VARIANTS = {
		A: { name: 'Sections that collapse', blurb: 'One column, state-at-a-glance headers, details on demand' },
		B: { name: 'Split view with a nav rail', blurb: 'Labeled index on the left, one panel at a time' },
		C: { name: 'Steps: quick take, then detail', blurb: 'Ratings first, everything else one tap away' },
	} as const;

	type VariantKey = keyof typeof VARIANTS;

	let variant = $state<VariantKey>('A');
	let mode = $state<'empty' | 'filled'>('filled');
	let frame = $state<'desktop' | 'phone'>('desktop');

	onMount(() => {
		const sp = new URL(window.location.href).searchParams;
		const v = sp.get('v');
		if (v === 'A' || v === 'B' || v === 'C') variant = v;
		const m = sp.get('mode');
		if (m === 'empty' || m === 'filled') mode = m;
		const f = sp.get('frame');
		if (f === 'phone' || f === 'desktop') frame = f;
	});

	$effect(() => {
		if (!browser) return;
		const url = new URL(window.location.href);
		url.searchParams.set('v', variant);
		url.searchParams.set('mode', mode);
		url.searchParams.set('frame', frame);
		window.history.replaceState({}, '', url);
	});

	const ROWS = [
		'Triple axel, then the quiet before the last jump',
		'Why the judges rewarded that skate',
		'A very long item title that will not fit on one line anywhere',
		'Coaching notes: edges, timing, and the last spin',
	];
</script>

<div class="min-h-dvh bg-muted/50 flex flex-col items-center gap-4 p-6">
	<!-- The frame stands in for the app's page: the real editor is a 760px dialog over the grid. -->
	<div
		class="relative shrink-0 overflow-hidden rounded-xl border border-border bg-background shadow-sm"
		style="width: {frame === 'desktop' ? 1200 : 390}px; height: 760px;"
	>
		<div class="p-6">
			<h1 class="text-2xl font-semibold">Perspectives</h1>
			<p class="mt-1 text-sm text-muted-foreground">Ratings rolled up by item, or every rating broken out.</p>
			<div class="mt-4 divide-y divide-border rounded-lg border border-border">
				{#each ROWS as row}
					<div class="flex items-center justify-between gap-3 px-3 py-3 text-sm">
						<span class="truncate">{row}</span>
						<span class="shrink-0 tabular-nums text-muted-foreground">9.5 · 8.0 · — · 7.5</span>
					</div>
				{/each}
			</div>
		</div>

		<!-- The variant owns everything inside the frame: backdrop, dialog or sheet, actions. -->
		{#key `${variant}-${mode}-${frame}`}
			{#if variant === 'A'}
				<PerspectiveEditorA {mode} {frame} />
			{:else if variant === 'B'}
				<PerspectiveEditorB {mode} {frame} />
			{:else}
				<PerspectiveEditorC {mode} {frame} />
			{/if}
		{/key}
	</div>

	<p class="max-w-2xl text-xs text-muted-foreground">
		Prototype: nothing here saves. Switch structures, fill state and frame; click around each one the way you would
		use the real editor.
	</p>
</div>

<!-- Switcher: fixed so it never overlaps what is being compared. -->
<div
	class="fixed bottom-4 left-1/2 z-[200] flex -translate-x-1/2 flex-wrap items-center justify-center gap-3 rounded-xl border border-border bg-popover/95 px-3 py-2 shadow-lg backdrop-blur"
>
	<div class="flex items-center gap-1">
		{#each Object.entries(VARIANTS) as [key, meta] (key)}
			<button
				type="button"
				onclick={() => (variant = key as VariantKey)}
				class="rounded-md px-2.5 py-1.5 text-left text-xs transition-colors {variant === key
					? 'bg-primary text-primary-foreground'
					: 'hover:bg-muted'}"
			>
				<span class="font-semibold">{key} · {meta.name}</span>
				<span class={variant === key ? 'block text-primary-foreground/80' : 'block text-muted-foreground'}>
					{meta.blurb}
				</span>
			</button>
		{/each}
	</div>

	<div class="h-8 w-px bg-border"></div>

	<div class="flex items-center gap-1 text-xs">
		{#each ['empty', 'filled'] as m (m)}
			<button
				type="button"
				onclick={() => (mode = m as 'empty' | 'filled')}
				class="rounded-md px-2 py-1.5 capitalize transition-colors {mode === m ? 'bg-foreground text-background' : 'hover:bg-muted'}"
			>
				{m}
			</button>
		{/each}
		{#each ['desktop', 'phone'] as f (f)}
			<button
				type="button"
				onclick={() => (frame = f as 'desktop' | 'phone')}
				class="rounded-md px-2 py-1.5 capitalize transition-colors {frame === f ? 'bg-foreground text-background' : 'hover:bg-muted'}"
			>
				{f}
			</button>
		{/each}
	</div>
</div>
