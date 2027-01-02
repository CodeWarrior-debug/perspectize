<script lang="ts">
	import { NO_AUTOFILL } from '#lib/utils/noAutofill.js';
	import XIcon from '@lucide/svelte/icons/x';
	import SearchIcon from '@lucide/svelte/icons/search';
	import RatingInput from '#lib/components/RatingInput.svelte';
	import { FEEL_WHEEL, FAMILY_ORDER, searchExtendedFeelings, type ExtendedFeeling } from '#lib/data/feelings.js';

	export interface Feeling {
		emoji: string;
		label?: string | null;
		intensity: number;
		note?: string | null;
	}

	const MAX_FEELINGS = 10;

	let {
		value = $bindable<Feeling[]>([]),
		readOnly = false,
	}: {
		value?: Feeling[];
		/** Shows the picked feelings with no way to change them. */
		readOnly?: boolean;
	} = $props();

	let searchQuery = $state('');
	let searchResults = $derived<ExtendedFeeling[]>(searchQuery.trim() ? searchExtendedFeelings(searchQuery) : []);

	// Group search results by family so the list reads as a browsed picker,
	// not a flat wall of emoji.
	let groupedResults = $derived(
		FAMILY_ORDER.map(({ family, header }) => ({
			header,
			items: searchResults.filter((f) => f.family === family),
		})).filter((g) => g.items.length > 0),
	);

	const atCap = $derived(value.length >= MAX_FEELINGS);

	function isSelected(emoji: string): boolean {
		return value.some((f) => f.emoji === emoji);
	}

	function addFeeling(emoji: string, label: string) {
		if (atCap || isSelected(emoji)) return;
		value = [...value, { emoji, label, intensity: 5000, note: null }];
	}

	// A newly picked feeling is stored at the neutral 5000, but its stepper must
	// look unset (grey 5.000, like every other untouched rating) until the user
	// actually sets an intensity. Feelings that arrive already saved count as set.
	let touched = $state<string[]>(value.map((f) => f.emoji));

	function removeFeeling(emoji: string) {
		value = value.filter((f) => f.emoji !== emoji);
		touched = touched.filter((e) => e !== emoji);
	}

	function updateIntensity(emoji: string, intensity: number | null) {
		touched = intensity === null ? touched.filter((e) => e !== emoji) : [...new Set([...touched, emoji])];
		value = value.map((f) => (f.emoji === emoji ? { ...f, intensity: intensity ?? 5000 } : f));
	}

	function updateNote(emoji: string, note: string) {
		value = value.map((f) => (f.emoji === emoji ? { ...f, note: note || null } : f));
	}

	// Labels are always visible (not just on hover title) so the emotion name
	// reads on touch devices, which have no hover state. 20 labeled items
	// around one ring would collide arc-to-arc, so every other item sits on
	// an outer ring — halves the angular density each ring has to absorb
	// (36° apart instead of 18°) without shrinking the wheel to fit text.
	// Coordinates are in a 320-unit square, placed as percentages so the wheel
	// can shrink to a narrow phone drawer without its outer items overflowing.
	const SIZE = 320;
	const CENTER = SIZE / 2;
	const RADIUS_INNER = 82;
	const RADIUS_OUTER = 138;

	function wheelPosition(angleDeg: number, ring: number): string {
		const radius = ring === 0 ? RADIUS_INNER : RADIUS_OUTER;
		const rad = ((angleDeg - 90) * Math.PI) / 180; // -90 so 0deg = top
		const x = CENTER + radius * Math.cos(rad);
		const y = CENTER + radius * Math.sin(rad);
		return `left: ${(x / SIZE) * 100}%; top: ${(y / SIZE) * 100}%;`;
	}
</script>

<div class="flex flex-col gap-4">
	<!-- The wheel itself: 20 emoji positioned by angle, alternating inner/outer
	     ring so each item's always-visible label has room to breathe. -->
	<div class="relative mx-auto w-full max-w-[320px] aspect-square">
		{#each FEEL_WHEEL as f, i (f.angle)}
			{@const selected = isSelected(f.emoji)}
			<button
				type="button"
				class="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-0.5 transition-transform"
				class:opacity-40={selected !== readOnly}
				class:scale-90={selected && !readOnly}
				style={wheelPosition(f.angle, i % 2)}
				disabled={readOnly || (atCap && !selected)}
				onclick={() => (selected ? removeFeeling(f.emoji) : addFeeling(f.emoji, f.label))}
				aria-pressed={selected}
				aria-label={f.label}
				title={f.label}
			>
				<span class="text-2xl leading-none">{f.emoji}</span>
				<span class="text-[11px] leading-none text-muted-foreground text-center max-w-[52px] truncate">
					{f.label}
				</span>
			</button>
		{/each}
	</div>

	<!-- Search for anything beyond the 20 on the wheel -->
	{#if !readOnly}
		<div class="relative">
			<SearchIcon class="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
			<input
				{...NO_AUTOFILL}
				type="text"
				bind:value={searchQuery}
				placeholder="Search more feelings — e.g. nervous"
				disabled={atCap}
				class="w-full rounded-md border border-border bg-card pl-8 pr-3 py-1.5 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
			/>
		</div>
	{/if}

	{#if groupedResults.length > 0}
		<div class="max-h-40 overflow-y-auto rounded-md border border-border">
			{#each groupedResults as group (group.header)}
				<div class="px-2 py-1.5">
					<div class="text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground px-1">
						{group.header}
					</div>
					<div class="flex flex-wrap gap-1 mt-1">
						{#each group.items as item (item.emoji)}
							<button
								type="button"
								class="flex items-center gap-1 rounded-full border border-border px-2 py-1 text-sm hover:bg-muted disabled:opacity-40"
								disabled={atCap || isSelected(item.emoji)}
								onclick={() => {
									addFeeling(item.emoji, item.label);
									searchQuery = '';
								}}
							>
								<span>{item.emoji}</span>
								<span class="text-xs text-muted-foreground">{item.label}</span>
							</button>
						{/each}
					</div>
				</div>
			{/each}
		</div>
	{/if}

	{#if atCap && !readOnly}
		<p class="text-xs text-muted-foreground text-center">Up to {MAX_FEELINGS} feelings per perspective</p>
	{/if}

	<!-- Selected feelings: intensity + optional note -->
	{#if value.length > 0}
		<div class="flex flex-col gap-2">
			{#each value as f (f.emoji)}
				<div class="rounded-md border border-border p-2.5 flex flex-col gap-2">
					<div class="flex items-center justify-between gap-2">
						<span class="flex items-center gap-1.5 text-sm font-medium">
							<span class="text-lg leading-none">{f.emoji}</span>
							{f.label}
						</span>
						{#if !readOnly}
							<button
								type="button"
								onclick={() => removeFeeling(f.emoji)}
								class="flex size-6 shrink-0 items-center justify-center text-muted-foreground hover:opacity-70"
								aria-label="Remove {f.label}"
							>
								<XIcon class="size-3.5" />
							</button>
						{/if}
					</div>
					<RatingInput
						label="Intensity"
						name="feeling-{f.emoji}-intensity"
						bind:value={
							() => (readOnly || touched.includes(f.emoji) ? f.intensity : null), (v) => updateIntensity(f.emoji, v)
						}
						compact
						trackWidth={110}
						{readOnly}
					/>
					{#if readOnly}
						{#if f.note}
							<p class="text-sm text-foreground whitespace-pre-wrap">{f.note}</p>
						{/if}
					{:else}
						<textarea
							{...NO_AUTOFILL}
							value={f.note ?? ''}
							oninput={(e) => updateNote(f.emoji, e.currentTarget.value)}
							placeholder="Why / nuance / observations…"
							rows={2}
							class="w-full rounded-md border border-border bg-card px-2.5 py-1.5 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring resize-none"
						></textarea>
					{/if}
				</div>
			{/each}
		</div>
	{/if}
</div>
