<script lang="ts">
	/**
	 * PROTOTYPE (throwaway) — variant B: a split dialog whose navigation is explicit.
	 *
	 * An index on the left (a horizontally scrollable segmented control on the phone) names
	 * every section and carries a live status, and only one panel shows at a time. Header,
	 * index and footer never scroll; only the panel between them does.
	 *
	 * Nothing here saves: the delete control opens its own confirm, and Delete / Cancel /
	 * Save change no data.
	 */
	import { untrack } from 'svelte';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import { Button, Switch } from '#lib/components/shadcn/index.js';
	import RatingInput from '#lib/components/RatingInput.svelte';
	import Thumbs from '#lib/components/Thumbs.svelte';
	import FeelWheel from '#lib/components/FeelWheel.svelte';
	import CommentsEditor from '#lib/components/CommentsEditor.svelte';
	import AddFieldSearch from '#lib/components/AddFieldSearch.svelte';
	import type { FieldDef } from '#lib/components/AddFieldSearch.svelte';
	import { hasReviewContent, reviewPreviewText } from '#lib/utils/reviewContent.js';
	import {
		CONTENT_NAME,
		fixture,
		type Feeling,
		type RatingField,
	} from '#lib/components/prototypes/perspectiveFixture.js';

	const {
		mode,
		frame,
	}: {
		mode: 'empty' | 'filled';
		frame: 'desktop' | 'phone';
	} = $props();

	const isEditMode = $derived(mode === 'filled');
	const title = $derived(isEditMode ? 'Edit perspective' : 'Add perspective');
	// The preview page keys on mode, so the fixture is read once at mount; from then on the
	// form's own state is what the panels show.
	const seed = untrack(() => fixture(mode));

	const SECTION_KEYS = ['ratings', 'feelings', 'review', 'sharing'] as const;
	type SectionKey = (typeof SECTION_KEYS)[number];

	/** What each section is for, in the user's words. */
	const SECTION_META: Record<SectionKey, { label: string; purpose: string }> = {
		ratings: { label: 'Ratings', purpose: 'Rate the overall take, then as many fields as you care about.' },
		feelings: { label: 'Feelings', purpose: 'What it left you feeling, and how strongly.' },
		review: { label: 'Review', purpose: 'Your written take, in your own words.' },
		sharing: { label: 'Sharing', purpose: 'Who can read this perspective.' },
	};

	/** The four ratings every perspective has; the rest arrive through "Add a field". */
	const CORE_KEYS = ['quality', 'agreement', 'importance', 'confidence'];

	let like = $state<'THUMBS_UP' | 'THUMBS_DOWN' | null>(seed.like);
	let fields = $state<RatingField[]>(seed.fields);
	let feelings = $state<Feeling[]>(seed.feelings);
	let review = $state(seed.review);
	let isPrivate = $state(seed.isPrivate);
	let confirmingDelete = $state(false);
	let section = $state<SectionKey>('ratings');

	const ratedCount = $derived(fields.filter((f) => f.value !== null).length);
	const reviewChars = $derived(hasReviewContent(review) ? reviewPreviewText(review).length : 0);

	/** Live status per section; an em dash is the "nothing here yet" cue. */
	const status: Record<SectionKey, string> = $derived({
		ratings: ratedCount > 0 ? `${ratedCount} rated` : '—',
		feelings: feelings.length > 0 ? `${feelings.length} added` : '—',
		review: reviewChars > 0 ? `${reviewChars.toLocaleString('en-US')} chars` : '—',
		sharing: isPrivate ? 'Private' : 'Public',
	});

	function fieldValue(key: string): number | null {
		return fields.find((f) => f.key === key)?.value ?? null;
	}

	function setFieldValue(key: string, value: number | null) {
		fields = fields.map((f) => (f.key === key ? { ...f, value } : f));
	}

	function addField(def: FieldDef) {
		fields = [...fields, { key: def.key, label: def.label, desc: def.desc ?? '', value: null }];
	}

	function removeField(key: string) {
		fields = fields.filter((f) => f.key !== key);
	}
</script>

<!-- Title row: shared by both frames, in each frame's own shape. -->
{#snippet heading(compact: boolean)}
	<div class={compact ? 'shrink-0 px-4 pb-2 pt-1.5' : 'shrink-0 px-5 py-3.5'}>
		<h2 id="proto-b-title" class="truncate font-semibold tracking-tight {compact ? 'text-base' : 'text-lg'}">
			{title}
		</h2>
		<p class="mt-0.5 truncate font-serif text-muted-foreground {compact ? 'text-xs' : 'text-[13px]'}">
			{CONTENT_NAME}
		</p>
	</div>
{/snippet}

<!-- Desktop: the index rail. One row per section, the current one marked by a leading bar,
     a bold label and a caret — never by colour alone. -->
{#snippet indexRail()}
	<nav aria-label="Perspective sections" class="w-[236px] shrink-0 overflow-y-auto border-r border-border py-2">
		{#each SECTION_KEYS as key (key)}
			{@const current = section === key}
			<button
				type="button"
				onclick={() => (section = key)}
				aria-current={current ? 'true' : undefined}
				class="flex min-h-[52px] w-full items-center gap-3 border-l-4 py-2 pl-3.5 pr-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-none {current
					? 'border-primary bg-accent'
					: 'border-transparent hover:bg-muted'}"
			>
				<span class="min-w-0 flex-1">
					<span class="block truncate text-sm {current ? 'font-semibold' : 'font-medium'}">
						{SECTION_META[key].label}
					</span>
					{#if status[key] === '—'}
						<span class="mt-0.5 block text-xs text-muted-foreground" aria-label="Nothing added yet">— nothing yet</span>
					{:else}
						<span class="mt-0.5 block text-xs tabular-nums text-muted-foreground">{status[key]}</span>
					{/if}
				</span>
				{#if current}
					<span class="text-primary" aria-hidden="true">▸</span>
				{/if}
			</button>
		{/each}
	</nav>
{/snippet}

<!-- Phone: the same four sections as a horizontally scrollable segmented control pinned
     under the title. The current one is marked by a leading dot, a bold label and a ring. -->
{#snippet segments()}
	<div class="flex shrink-0 gap-1.5 overflow-x-auto border-b border-border px-3 pb-2.5 [scrollbar-width:none]">
		{#each SECTION_KEYS as key (key)}
			{@const current = section === key}
			<button
				type="button"
				onclick={() => (section = key)}
				aria-current={current ? 'true' : undefined}
				class="flex min-h-11 shrink-0 flex-col justify-center gap-0.5 rounded-lg border px-3 py-1.5 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none {current
					? 'border-primary bg-accent'
					: 'border-border'}"
			>
				<span class="flex items-center gap-1.5 whitespace-nowrap">
					{#if current}
						<span class="size-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true"></span>
					{/if}
					<span class="text-[13px] {current ? 'font-semibold' : 'font-medium'}">{SECTION_META[key].label}</span>
				</span>
				<span class="whitespace-nowrap text-[11px] tabular-nums text-muted-foreground">{status[key]}</span>
			</button>
		{/each}
	</div>
{/snippet}

<!-- What this panel is for, in one line. -->
{#snippet panelHeader()}
	<div class="{frame === 'phone' ? 'px-4' : 'px-5'} shrink-0 border-b border-border py-2.5">
		<h3 class="text-sm font-semibold">{SECTION_META[section].label}</h3>
		<p class="text-xs text-muted-foreground">{SECTION_META[section].purpose}</p>
	</div>
{/snippet}

{#snippet panelBody()}
	{#if section === 'ratings'}
		<div class="flex flex-col gap-4">
			<div class="flex items-center gap-3 rounded-lg border border-border bg-card px-3.5 py-2.5">
				<span class="text-[11px] font-medium tracking-[0.06em] text-muted-foreground uppercase">Overall</span>
				<Thumbs
					value={like}
					onChange={(val) => {
						like = val;
					}}
					size="md"
				/>
			</div>

			<div class="grid grid-cols-2 gap-3">
				{#each fields as field (field.key)}
					<div class="relative">
						<RatingInput
							label={field.label}
							name={field.key}
							compact
							trackWidth={110}
							bind:value={() => fieldValue(field.key), (v) => setFieldValue(field.key, v)}
							onRemove={CORE_KEYS.includes(field.key) ? undefined : () => removeField(field.key)}
						/>
					</div>
				{/each}
			</div>

			<AddFieldSearch
				addedKeys={fields.map((f) => f.key)}
				onAdd={addField}
				placeholder="Add a field — e.g. clarity"
				dense
			/>
		</div>
	{:else if section === 'feelings'}
		<div class="flex flex-col gap-3">
			<div class="rounded-lg border border-border p-3">
				<FeelWheel bind:value={feelings} />
			</div>
			<p class="text-xs text-muted-foreground">
				Feelings are kept on their own, each with its own intensity and note, so the ratings stay about the work.
			</p>
		</div>
	{:else if section === 'review'}
		<div class="flex flex-col gap-2">
			<CommentsEditor
				value={review}
				onChange={(html) => (review = html)}
				minHeight={frame === 'phone' ? 150 : 220}
				toolbar="full"
				isMobile={frame === 'phone'}
			/>
			<p class="text-xs text-muted-foreground">
				Written reviews are public with the perspective; private ones stay yours.
			</p>
		</div>
	{:else}
		<div class="flex flex-col gap-3">
			<label
				for="proto-b-private"
				class="flex min-h-14 cursor-pointer items-center justify-between gap-3 rounded-lg border border-border px-3.5 py-3"
			>
				<span class="flex min-w-0 flex-col">
					<span class="text-sm font-medium">Private</span>
					<span class="text-xs text-muted-foreground">Only you can read a private perspective</span>
				</span>
				<Switch id="proto-b-private" bind:checked={isPrivate} aria-label="Private" />
			</label>
			<p class="text-sm text-muted-foreground">
				{isPrivate
					? 'Only you can read this perspective. It stays out of your public profile and the item page.'
					: 'Anyone who can see this video can read this perspective, along with your name and ratings.'}
			</p>
		</div>
	{/if}
{/snippet}

<!-- Footer: identical in both frames, and never inside the scrolling region. -->
{#snippet footer()}
	<div
		class="flex shrink-0 items-center gap-2.5 border-t border-border bg-background py-3.5 {frame === 'phone'
			? 'px-4'
			: 'px-5'}"
	>
		{#if confirmingDelete}
			<div class="flex flex-1 flex-col gap-2" role="alertdialog" aria-labelledby="proto-b-delete-confirm">
				<p id="proto-b-delete-confirm" class="text-sm">Delete this perspective? This can't be undone.</p>
				<div class="flex gap-2.5">
					<Button
						type="button"
						variant="outline"
						class="flex-1 {frame === 'phone' ? 'h-11' : 'h-9'}"
						onclick={() => (confirmingDelete = false)}
					>
						Keep it
					</Button>
					<Button
						type="button"
						variant="destructive"
						class="flex-1 {frame === 'phone' ? 'h-11' : 'h-9'}"
						onclick={() => (confirmingDelete = false)}
					>
						Delete
					</Button>
				</div>
			</div>
		{:else}
			{#if isEditMode}
				<Button
					type="button"
					variant="outline"
					class="shrink-0 {frame === 'phone' ? 'size-11' : 'size-9'} text-destructive hover:text-destructive"
					aria-label="Delete perspective"
					title="Delete perspective"
					onclick={() => (confirmingDelete = true)}
				>
					<Trash2Icon class="size-4" />
				</Button>
			{/if}
			<Button
				type="button"
				variant="outline"
				class="flex-1 {frame === 'phone' ? 'h-11' : 'h-9'}"
				onclick={() => (confirmingDelete = false)}
			>
				Cancel
			</Button>
			<Button
				type="button"
				class="flex-1 {frame === 'phone' ? 'h-11' : 'h-9'}"
				onclick={() => (confirmingDelete = false)}
			>
				Save perspective
			</Button>
		{/if}
	</div>
{/snippet}

<div class="absolute inset-0 bg-black/45">
	{#if frame === 'desktop'}
		<!-- Centered dialog: 760px wide, never taller than 90% of the frame. -->
		<div
			role="dialog"
			aria-modal="true"
			aria-labelledby="proto-b-title"
			class="absolute top-1/2 left-1/2 flex max-h-[90%] w-[760px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-border bg-background shadow-2xl"
		>
			{@render heading(false)}
			<div class="flex min-h-0 flex-1">
				{@render indexRail()}
				<div class="flex min-w-0 flex-1 flex-col">
					{@render panelHeader()}
					<div class="min-h-0 flex-1 overflow-y-auto px-5 py-4">
						{@render panelBody()}
					</div>
				</div>
			</div>
			{@render footer()}
		</div>
	{:else}
		<!-- Mobile: a bottom sheet with a grabber and safe padding at the bottom. -->
		<div
			role="dialog"
			aria-modal="true"
			aria-labelledby="proto-b-title"
			class="absolute inset-x-0 bottom-0 flex max-h-[90%] flex-col overflow-hidden rounded-t-2xl border border-b-0 border-border bg-background shadow-2xl"
			style="padding-bottom: env(safe-area-inset-bottom);"
		>
			<div class="flex shrink-0 justify-center pt-2.5">
				<div class="h-1 w-9 rounded-full bg-foreground/20"></div>
			</div>
			{@render heading(true)}
			{@render segments()}
			<div class="flex min-h-0 flex-1 flex-col">
				{@render panelHeader()}
				<div class="min-h-0 flex-1 overflow-y-auto px-4 py-3.5">
					{@render panelBody()}
				</div>
			</div>
			{@render footer()}
		</div>
	{/if}
</div>
