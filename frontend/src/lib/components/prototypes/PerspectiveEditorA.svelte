<!--
	PROTOTYPE (throwaway, delete with /prototype-perspective-editor): variant A of the
	perspective-editor redesign — one dialog holding ONE scrollable column of COLLAPSIBLE
	SECTIONS, each header a full-width button carrying a summary of what is inside, so the
	collapsed state still says what the person has.

	The frame it is rendered in is `position: relative` and owns the size, so everything
	here is absolutely positioned inside it: never `fixed`, never a viewport unit for
	height. Nothing saves, fetches or persists.
-->
<script lang="ts">
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import XIcon from '@lucide/svelte/icons/x';
	import { tick, untrack } from 'svelte';
	import AddFieldSearch from '#lib/components/AddFieldSearch.svelte';
	import CommentsEditor from '#lib/components/CommentsEditor.svelte';
	import FeelWheel from '#lib/components/FeelWheel.svelte';
	import RatingInput from '#lib/components/RatingInput.svelte';
	import Thumbs from '#lib/components/Thumbs.svelte';
	import { Button, Label, Switch } from '#lib/components/shadcn/index.js';
	import {
		CONTENT_NAME,
		CORE_FIELD_KEYS,
		fixture,
		type Feeling,
	} from '#lib/components/prototypes/perspectiveFixture.js';

	let { mode, frame }: { mode: 'empty' | 'filled'; frame: 'desktop' | 'phone' } = $props();

	// Initial state only: the prototype route remounts this component per mode/frame (`{#key}`),
	// so `mode` and `frame` are read once here and never tracked.
	const seed = untrack(() => fixture(mode));

	let like = $state(seed.like);
	let fields = $state(seed.fields);
	let feelings = $state<Feeling[]>(seed.feelings);
	let review = $state(seed.review);
	let isPrivate = $state(seed.isPrivate);

	type SectionKey = 'take' | 'feelings' | 'review' | 'sharing';
	const SECTION_ORDER: SectionKey[] = ['take', 'feelings', 'review', 'sharing'];
	const SECTION_TITLE: Record<SectionKey, string> = {
		take: 'Your take',
		feelings: 'Feelings',
		review: 'Review',
		sharing: 'Sharing',
	};
	/** The four ratings the collapsed "Your take" summary reads out, in order. */
	const SUMMARY_KEYS = ['quality', 'agreement', 'importance', 'confidence'];

	let open = $state<Record<SectionKey, boolean>>(
		untrack(() => ({
			take: true,
			feelings: mode === 'filled',
			review: seed.review.trim().length > 0,
			sharing: false,
		})),
	);

	let scroller = $state<HTMLDivElement | null>(null);

	/** A stored rating reads as 0–10 in the UI; the field holds 0–10000. */
	const display = (value: number | null) => (value === null ? '—' : String(Math.round(value / 100) / 10));

	const addedKeys = $derived(fields.map((f) => f.key));

	/** The review is stored as HTML; the summary counts the words the person actually wrote. */
	const reviewText = $derived(review.replace(/<[^>]*>|\s+/g, ' ').trim());

	// An open section reads as open by shape, not colour alone: stronger border and raised
	// background plus the rotated chevron; a chip for an open section is underlined too.
	const sectionClass = (isOpen: boolean) =>
		isOpen ? 'border-primary/40 bg-card shadow-sm' : 'border-border/80 bg-background';
	const headerClass = (isOpen: boolean) =>
		isOpen ? 'rounded-t-lg border-b border-border bg-muted/60' : 'hover:bg-muted/40';
	const chipClass = (isOpen: boolean) =>
		isOpen
			? 'border-foreground/30 bg-muted font-semibold underline decoration-2 underline-offset-2'
			: 'border-border text-muted-foreground hover:bg-muted';

	const summaries = $derived<Record<SectionKey, string>>({
		take: SUMMARY_KEYS.map((key) => {
			const field = fields.find((f) => f.key === key);
			return `${field?.label ?? key} ${display(field?.value ?? null)}`;
		}).join(' · '),
		feelings: feelings.length === 0 ? 'Nothing yet' : `${feelings.length} feeling${feelings.length === 1 ? '' : 's'}`,
		review: reviewText.length === 0 ? 'Write a review' : `${reviewText.length.toLocaleString()} characters`,
		sharing: isPrivate ? 'Private' : 'Public',
	});

	const wrapperClass = $derived(frame === 'desktop' ? 'items-center justify-center p-4' : 'items-end justify-center');
	const dialogClass = $derived(
		frame === 'desktop' ? 'max-h-[90%] max-w-[760px] rounded-xl' : 'max-h-[92%] rounded-t-2xl',
	);
	/** A phone frame gets a 44px touch target on every action in the footer. */
	const footerSize = $derived(frame === 'phone' ? 'h-11' : '');

	function toggle(key: SectionKey) {
		open[key] = !open[key];
	}

	/** Chips are the map of the dialog: open the section, then bring it into view. */
	async function jumpTo(key: SectionKey) {
		open[key] = true;
		await tick();
		const el = scroller?.querySelector<HTMLElement>(`[data-section="${key}"]`);
		if (!el || !scroller) return;
		// Layout offsets, not visual ones, so the current scroll position does not matter.
		scroller.scrollTo({ top: el.offsetTop - scroller.offsetTop - 8, behavior: 'smooth' });
	}

	function addField(field: { key: string; label: string; desc?: string }) {
		if (fields.some((f) => f.key === field.key)) return;
		fields = [...fields, { key: field.key, label: field.label, desc: field.desc ?? '', value: null }];
	}

	function removeField(key: string) {
		fields = fields.filter((f) => f.key !== key);
	}
</script>

<div class="absolute inset-0 bg-black/45" aria-hidden="true"></div>

<div class="absolute inset-0 flex {wrapperClass}">
	<div
		role="dialog"
		aria-modal="true"
		aria-labelledby="proto-a-title"
		class="relative flex w-full flex-col overflow-hidden border border-border bg-background shadow-2xl {dialogClass}"
	>
		{#if frame === 'phone'}
			<!-- Grabber: this frame stands in for a bottom sheet, not a dialog. -->
			<div class="flex shrink-0 justify-center pt-2" aria-hidden="true">
				<div class="h-1 w-10 rounded-full bg-muted-foreground/40"></div>
			</div>
		{/if}

		<!-- Title + jump chips: the chips double as the map of the dialog. -->
		<div class="shrink-0 px-4 pt-3 pb-2">
			<div class="flex items-start justify-between gap-2">
				<div class="min-w-0">
					<h2 id="proto-a-title" class="text-base font-semibold">Your perspective</h2>
					<p class="mt-0.5 truncate text-xs text-muted-foreground">{CONTENT_NAME}</p>
				</div>
				<Button variant="ghost" size="icon-sm" aria-label="Close" class="shrink-0">
					<XIcon class="size-4" />
				</Button>
			</div>

			<div class="mt-2 flex items-center gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Jump to a section">
				{#each SECTION_ORDER as key (key)}
					<button
						type="button"
						onclick={() => jumpTo(key)}
						aria-current={open[key] ? 'true' : undefined}
						class="flex min-h-6 shrink-0 items-center rounded-full border px-2.5 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none {chipClass(
							open[key],
						)}"
					>
						{SECTION_TITLE[key]}
					</button>
				{/each}
			</div>
		</div>

		<!-- The only scrolling region in the dialog: actions and titles stay put. -->
		<div bind:this={scroller} class="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-4 pt-1 pb-3">
			{#each SECTION_ORDER as key (key)}
				<section data-section={key} class="rounded-lg border transition-colors {sectionClass(open[key])}">
					<button
						type="button"
						id="proto-a-{key}-header"
						aria-expanded={open[key]}
						aria-controls="proto-a-{key}-panel"
						onclick={() => toggle(key)}
						class="flex min-h-11 w-full items-center gap-2 px-3 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none {headerClass(
							open[key],
						)}"
					>
						<ChevronDownIcon
							class="size-4 shrink-0 text-muted-foreground transition-transform {open[key] ? '' : '-rotate-90'}"
						/>
						<span class="flex min-w-0 flex-1 {frame === 'phone' ? 'flex-col' : 'items-center gap-2'}">
							<span class="text-sm font-medium">{SECTION_TITLE[key]}</span>
							<span class="truncate text-xs text-muted-foreground {frame === 'phone' ? '' : 'ml-auto'}">
								{summaries[key]}
							</span>
						</span>
					</button>

					<div id="proto-a-{key}-panel" role="region" aria-labelledby="proto-a-{key}-header" hidden={!open[key]}>
						{#if open[key]}
							{#if key === 'take'}
								<div class="space-y-3 p-3">
									<div class="flex items-center justify-center gap-3 border-b border-border pb-2.5">
										<span class="text-xs font-medium text-muted-foreground">Overall</span>
										<Thumbs value={like} onChange={(v) => (like = v)} />
									</div>

									<div class="{frame === 'phone' ? 'grid-cols-2' : 'grid-cols-4'} grid gap-x-2 gap-y-3">
										{#each fields as f (f.key)}
											<div title={f.desc || undefined}>
												<RatingInput
													label={f.label}
													bind:value={f.value}
													name={f.key}
													compact
													onRemove={CORE_FIELD_KEYS.includes(f.key) ? undefined : () => removeField(f.key)}
												/>
											</div>
										{/each}
									</div>

									<AddFieldSearch {addedKeys} onAdd={addField} dense />
								</div>
							{:else if key === 'feelings'}
								<!-- The wheel keeps its own controls; the panel bounds how much of the column it takes. -->
								<div class="overflow-y-auto p-3 {frame === 'phone' ? 'max-h-[240px]' : 'max-h-[330px]'}">
									<div class="mx-auto {frame === 'phone' ? 'max-w-[190px]' : 'max-w-[260px]'}">
										<FeelWheel bind:value={feelings} />
									</div>
								</div>
							{:else if key === 'review'}
								<div class="p-3">
									<CommentsEditor
										value={review}
										onChange={(html) => (review = html)}
										minHeight={frame === 'phone' ? 88 : 120}
										toolbar="basic"
										isMobile={frame === 'phone'}
										placeholder="What did you think of it?"
									/>
								</div>
							{:else}
								<div class="flex items-start justify-between gap-3 p-3">
									<div class="min-w-0">
										<Label for="proto-a-private" class="text-sm">Private</Label>
										<p id="proto-a-private-desc" class="mt-1 text-xs text-muted-foreground">
											Only you can see a private perspective. Public ones show up in lists and other people's views.
										</p>
									</div>
									<Switch
										id="proto-a-private"
										bind:checked={isPrivate}
										class="h-6"
										aria-describedby="proto-a-private-desc"
									/>
								</div>
							{/if}
						{/if}
					</div>
				</section>
			{/each}
		</div>

		<!-- Footer sits outside the scrolling region, so the primary action never scrolls away. -->
		<div
			class="flex shrink-0 items-center gap-2 border-t border-border px-4 pt-3 {frame === 'phone'
				? 'pb-[max(0.75rem,env(safe-area-inset-bottom))]'
				: 'pb-3'}"
		>
			{#if mode === 'filled'}
				<Button variant="ghost" class="{footerSize} gap-1.5 text-muted-foreground hover:text-destructive">
					<Trash2Icon class="size-4" />
					Delete
				</Button>
			{/if}
			<Button variant="outline" class={footerSize}>Cancel</Button>
			<Button class="flex-1 {footerSize}">Save perspective</Button>
		</div>
	</div>
</div>
