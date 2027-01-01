<script lang="ts">
	/**
	 * PROTOTYPE (throwaway — delete with the prototype route).
	 *
	 * Structure C — a stepped dialog whose first step is the whole fast path.
	 * Step 1 "Your take" (thumbs + ratings + extra fields) carries Save perspective in its own
	 * footer, so rating alone finishes the job; steps 2–4 are labelled "Optional detail" and are
	 * reachable from step 1 in one click. Nothing here persists.
	 */
	import {
		fixture,
		CONTENT_NAME,
		CORE_FIELD_KEYS,
		CANDIDATE_FIELDS,
		type RatingField,
	} from '#lib/components/prototypes/perspectiveFixture.js';
	import { untrack } from 'svelte';
	import type { FieldDef } from '#lib/components/AddFieldSearch.svelte';
	import RatingInput from '#lib/components/RatingInput.svelte';
	import Thumbs from '#lib/components/Thumbs.svelte';
	import FeelWheel from '#lib/components/FeelWheel.svelte';
	import AddFieldSearch from '#lib/components/AddFieldSearch.svelte';
	import { Button, Label, Switch } from '#lib/components/shadcn/index.js';
	import CheckIcon from '@lucide/svelte/icons/check';
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import GlobeIcon from '@lucide/svelte/icons/globe';
	import LockIcon from '@lucide/svelte/icons/lock';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import XIcon from '@lucide/svelte/icons/x';

	let { mode, frame }: { mode: 'empty' | 'filled'; frame: 'desktop' | 'phone' } = $props();

	/** The dialog is the world inside the frame; it never uses viewport units. */
	const phone = $derived(frame === 'phone');
	const editing = $derived(mode === 'filled');

	/** The prototype route re-keys this component per mode, so the fixture is read once. */
	const seed = untrack(() => fixture(mode));

	let like = $state(seed.like);
	let fields = $state<RatingField[]>(seed.fields.map((f) => ({ ...f })));
	let feelings = $state(seed.feelings.map((f) => ({ ...f })));
	// The real review is rich-text HTML; the prototype shows the words.
	let review = $state(stripTags(seed.review));
	let isPrivate = $state(seed.isPrivate);

	let step = $state(1);
	/** Steps already opened: the indicator reaches back to any of them, and forward one at a time. */
	let maxStep = $state(1);
	let confirmingDelete = $state(false);
	/** Dismissing the dialog leaves the frame's list visible; the pill brings the editor back. */
	let open = $state(true);

	const STEPS = [
		{ n: 1, label: 'Your take' },
		{ n: 2, label: 'Feelings' },
		{ n: 3, label: 'Review' },
		{ n: 4, label: 'Sharing' },
	] as const;

	const coreKeys = new Set(CORE_FIELD_KEYS);
	const coreFields = $derived(fields.filter((f) => coreKeys.has(f.key)));
	const extraFields = $derived(fields.filter((f) => !coreKeys.has(f.key)));

	const hasTake = $derived(like !== null || coreFields.some((f) => f.value !== null));
	const hasReview = $derived(review.trim().length > 0);
	/** Index 0..3 — what each step already holds, so the indicator reads the state, not just the position. */
	const stepContent = $derived([hasTake, feelings.length > 0, hasReview, isPrivate]);
	const words = $derived(hasReview ? review.trim().split(/\s+/).length : 0);
	const currentLabel = $derived(STEPS[step - 1].label);

	function goto(n: number) {
		if (n <= maxStep) step = n;
	}
	function next() {
		step = Math.min(4, step + 1);
		maxStep = Math.max(maxStep, step);
	}
	function back() {
		step = Math.max(1, step - 1);
	}

	function setValue(key: string, v: number | null) {
		fields = fields.map((f) => (f.key === key ? { ...f, value: v } : f));
	}

	function addField(field: FieldDef) {
		const bare = field.key.replace(/^custom:/, '').toLowerCase();
		if (fields.some((f) => f.key === bare)) return;
		fields = [
			...fields,
			{
				key: bare,
				label: field.label,
				desc: field.desc ?? CANDIDATE_FIELDS.find((c) => c.key === bare)?.desc ?? 'Custom rating',
				value: null,
			},
		];
	}

	/** A core field always stays visible; its X clears the value, as in the real editor. */
	function removeField(key: string) {
		if (coreKeys.has(key)) setValue(key, null);
		else fields = fields.filter((f) => f.key !== key);
	}

	function stripTags(html: string) {
		return html
			.replace(/<[^>]+>/g, ' ')
			.replace(/\s+/g, ' ')
			.trim();
	}
</script>

<!-- Backdrop: the frame is the viewport, so nothing here is fixed. -->
<div class="absolute inset-0 bg-black/45" class:hidden={!open} aria-hidden="true"></div>

{#if !open}
	<button
		type="button"
		onclick={() => (open = true)}
		aria-label="Reopen the editor"
		class="absolute inset-0 flex items-center justify-center"
	>
		<span class="rounded-lg border border-border bg-background px-4 py-2 text-sm font-medium shadow-sm">
			Reopen editor
		</span>
	</button>
{/if}

<div
	role="dialog"
	aria-modal="true"
	aria-label={editing ? 'Edit perspective' : 'Add perspective'}
	class:hidden={!open}
	class={phone
		? 'absolute inset-x-0 bottom-0 flex max-h-[88%] flex-col overflow-hidden rounded-t-2xl border-t border-border bg-background shadow-2xl'
		: 'absolute top-1/2 left-1/2 flex max-h-[90%] w-[760px] max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-border bg-background shadow-2xl'}
>
	<header class="shrink-0 border-b border-border px-5 pt-3 pb-3">
		{#if phone}
			<div class="mb-2 flex justify-center"><div class="h-1 w-9 rounded-full bg-foreground/20"></div></div>
		{/if}
		<div class="flex items-start justify-between gap-3">
			<h2 class="text-lg font-semibold tracking-tight">{editing ? 'Edit perspective' : 'Add perspective'}</h2>
			<button
				type="button"
				aria-label="Close"
				onclick={() => (open = false)}
				class="-mt-1 -mr-1 flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
			>
				<XIcon class="size-4" />
			</button>
		</div>
		<p class="font-slot-cell line-clamp-1 font-serif text-[13px] text-muted-foreground">{CONTENT_NAME}</p>

		<!-- Indicator: position (current chip), progress ("Step 2 of 4"), and what each step holds -->
		<nav class="mt-3 flex flex-wrap items-center gap-x-1.5 gap-y-1.5" aria-label="Editor steps">
			{#each STEPS as s (s.n)}
				{#if s.n === 2}
					<span
						class="flex items-center gap-1 border-l border-border pl-2 text-[10px] font-medium tracking-[0.06em] text-muted-foreground uppercase"
					>
						Optional detail
					</span>
				{/if}
				<button
					type="button"
					onclick={() => goto(s.n)}
					disabled={s.n > maxStep}
					aria-current={step === s.n ? 'step' : undefined}
					aria-label="{s.label} — step {s.n} of 4{stepContent[s.n - 1] ? ', has content' : ', empty'}{s.n > maxStep
						? ', not opened yet'
						: ''}"
					class="flex min-h-8 items-center gap-1.5 rounded-full border px-2 text-xs transition-colors disabled:opacity-40 {step ===
					s.n
						? 'border-primary bg-primary/10 font-semibold text-foreground'
						: 'border-border text-muted-foreground hover:bg-muted'}"
				>
					<span
						class="flex size-4 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold tabular-nums {step ===
						s.n
							? 'bg-primary text-primary-foreground'
							: stepContent[s.n - 1]
								? 'bg-muted-foreground text-background'
								: 'bg-muted text-foreground'}"
					>
						{#if stepContent[s.n - 1] && step !== s.n}
							<CheckIcon class="size-2.5" strokeWidth={3} />
						{:else}
							{s.n}
						{/if}
					</span>
					{s.label}
				</button>
			{/each}
		</nav>
		<p class="mt-2 text-[11px] text-muted-foreground">
			Step {step} of 4 — {currentLabel}{step === 1 ? ' · rating alone is a complete answer' : ''}
		</p>
	</header>

	<!-- Only this region scrolls, so Save perspective is always in view. -->
	<div class="min-h-0 flex-1 overflow-y-auto overscroll-contain">
		{#if step === 1}
			<div class="flex flex-col gap-4 px-5 py-4 pb-4">
				<div class="flex items-center gap-3 rounded-lg border border-border px-3 py-2">
					<div class="flex min-w-0 flex-col">
						<Label for="c-overall">Overall</Label>
						<span class="text-xs text-muted-foreground">Thumbs up or down</span>
					</div>
					<div class="ml-auto shrink-0">
						<Thumbs value={like} onChange={(v) => (like = v)} />
					</div>
				</div>

				<!-- The picker sits above the grid it extends: its results open downward over the
				     grid, and below the grid they would fall outside the dialog's scroll region. -->
				<AddFieldSearch
					addedKeys={fields.map((f) => f.key)}
					onAdd={addField}
					placeholder="Add a field — e.g. clarity"
					dense
				/>

				<div class="grid grid-cols-2 gap-3">
					{#each fields as f (f.key)}
						<div class="relative">
							<RatingInput
								label={f.label}
								name={f.key}
								bind:value={() => f.value, (v) => setValue(f.key, v)}
								compact
								trackWidth={110}
								onRemove={() => removeField(f.key)}
							/>
						</div>
					{/each}
				</div>

				<p class="text-xs text-muted-foreground">
					{extraFields.length > 0
						? `+${extraFields.length} extra field${extraFields.length === 1 ? '' : 's'} — still just ratings. `
						: ''}Feelings, a review and sharing are optional.
				</p>
			</div>
		{:else if step === 2}
			<div class="flex flex-col gap-3 px-5 py-4">
				<p class="text-xs text-muted-foreground">Tap how it made you feel, then set how strongly. Up to 10 feelings.</p>
				<FeelWheel bind:value={feelings} />
			</div>
		{:else if step === 3}
			<div class="flex flex-col gap-3 px-5 py-4">
				<Label for="c-review">Your review</Label>
				<textarea
					id="c-review"
					bind:value={review}
					rows={phone ? 8 : 10}
					placeholder="What stayed with you? What would you say to someone who hasn't seen it?"
					class="font-slot-longform w-full resize-none rounded-lg border border-border bg-card px-3 py-2 font-serif text-sm leading-relaxed placeholder:text-muted-foreground focus:ring-2 focus:ring-ring focus:outline-none"
				></textarea>
				<p class="text-xs text-muted-foreground">
					{words}
					{words === 1 ? 'word' : 'words'} · plain here, rich text in the real editor.
				</p>
			</div>
		{:else}
			<div class="flex flex-col gap-3 px-5 py-4">
				<label
					class="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg border border-border px-3 py-3"
				>
					<span class="flex min-w-0 flex-col">
						<span class="text-sm font-medium">Private</span>
						<span class="text-xs text-muted-foreground">Only you can see private perspectives</span>
					</span>
					<Switch bind:checked={isPrivate} aria-label="Private" />
				</label>

				<div class="flex items-start gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm">
					{#if isPrivate}
						<LockIcon class="mt-0.5 size-4 shrink-0 text-muted-foreground" />
					{:else}
						<GlobeIcon class="mt-0.5 size-4 shrink-0 text-muted-foreground" />
					{/if}
					<span>
						{isPrivate ? 'Only you can read this perspective.' : 'Anyone signed in can read this perspective.'}
					</span>
				</div>

				<div class="rounded-lg border border-border px-3 py-2">
					<p class="text-[11px] font-medium tracking-[0.06em] text-muted-foreground uppercase">Included</p>
					<ul class="mt-1 flex flex-col gap-0.5 text-sm">
						<li>{like === null ? 'No overall rating' : like === 'THUMBS_UP' ? 'Thumbs up' : 'Thumbs down'}</li>
						<li>
							{coreFields.filter((f) => f.value !== null).length} of {coreFields.length} core ratings
							{extraFields.length > 0 ? ` · +${extraFields.length} extra` : ''}
						</li>
						<li>
							{feelings.length === 0
								? 'No feelings'
								: `${feelings.length} feeling${feelings.length === 1 ? '' : 's'}`}{hasReview
								? ' · a written review'
								: ' · no review'}
						</li>
					</ul>
				</div>
			</div>
		{/if}
	</div>

	<!-- Actions pinned in the dialog: Save never scrolls away. -->
	<footer
		class="flex shrink-0 items-center gap-2.5 border-t border-border bg-background px-5"
		style="padding-top: 14px; padding-bottom: {phone ? '18px' : '14px'};"
	>
		{#if confirmingDelete}
			<p class="flex-1 text-xs">Delete this perspective? This can't be undone.</p>
			<Button variant="outline" onclick={() => (confirmingDelete = false)}>Keep it</Button>
			<Button variant="destructive" class={phone ? 'h-11' : ''} onclick={() => (confirmingDelete = false)}>
				Delete
			</Button>
		{:else}
			{#if editing}
				<Button
					variant="outline"
					size="icon"
					aria-label="Delete perspective"
					title="Delete perspective"
					class="size-9 shrink-0 text-destructive hover:text-destructive"
					onclick={() => (confirmingDelete = true)}
				>
					<Trash2Icon class="size-4" />
				</Button>
			{/if}

			{#if step > 1}
				<!-- The phone footer cannot fit trash + a labelled Back + Next + Save at 390px
				     (measured: 12px over), so the sheet shows the chevron alone with a name. -->
				<Button
					variant="ghost"
					size={phone ? 'icon' : 'default'}
					aria-label="Back to {STEPS[step - 2].label}"
					title="Back to {STEPS[step - 2].label}"
					class="shrink-0"
					onclick={back}
				>
					<ChevronLeftIcon class="size-4" />
					{#if !phone}Back{/if}
				</Button>
			{/if}

			<div class="flex-1"></div>

			{#if step === 1}
				<Button variant="outline" class="shrink-0" onclick={next}>
					<PlusIcon class="size-4" />Add detail
				</Button>
			{:else if step < 4}
				<Button variant="outline" class="shrink-0" onclick={next}>
					Next<ChevronRightIcon class="size-4" />
				</Button>
			{/if}

			<Button class={phone ? 'h-11 flex-1' : ''} onclick={() => {}}>Save perspective</Button>
		{/if}
	</footer>
</div>
