<script lang="ts">
	import { onDestroy } from 'svelte';
	import { useSheetHistory } from '#lib/utils/sheetHistory.svelte.js';
	import {
		Dialog,
		DialogContent,
		DialogHeader,
		DialogTitle,
		Drawer,
		DrawerContent,
		DrawerHeader,
		DrawerTitle,
		Button,
		Label,
		Switch,
	} from '#lib/components/shadcn/index.js';
	import CommentsEditor from '#lib/components/CommentsEditor.svelte';
	import SafeHtml from '#lib/components/SafeHtml.svelte';
	import PerspectiveActions from '#lib/components/PerspectiveActions.svelte';
	import PerspectiveEditorHeader from '#lib/components/PerspectiveEditorHeader.svelte';
	import PerspectiveEditorNav, { type NavSection } from '#lib/components/PerspectiveEditorNav.svelte';
	import PerspectiveRatingsPanel from '#lib/components/PerspectiveRatingsPanel.svelte';
	import PerspectiveFeelingsPanel from '#lib/components/PerspectiveFeelingsPanel.svelte';
	import { hasReviewContent, reviewPreviewText } from '#lib/utils/reviewContent.js';
	import type { FieldDef } from '#lib/components/AddFieldSearch.svelte';
	import {
		usePerspectiveSave,
		isPerspectiveFormEmpty,
		type PerspectiveFormValues,
	} from '#lib/queries/perspectives/usePerspectiveSave.js';
	import type { PerspectiveItem } from '#lib/queries/perspectives/index.js';
	import type { Feeling } from '#lib/components/FeelWheel.svelte';

	/**
	 * PerspectivePopover — centered modal for creating or editing a perspective.
	 *
	 * Redesigned layout (Variation A):
	 * - Header with content title (single line, truncated)
	 * - Overall (thumbs) + Comment row directly under header
	 * - Scrollable body: 2x2 rating grid with dynamic field adding
	 * - Equal-width Save/Cancel buttons at bottom
	 */
	let {
		contentId,
		contentName,
		existingPerspective = null,
		userId,
		open = $bindable(true),
		onClose,
		onSuccess,
		readOnly = false,
		byline,
	}: {
		contentId: number;
		contentName: string;
		existingPerspective?: PerspectiveItem | null;
		userId: number;
		open?: boolean;
		onClose: () => void;
		/** Fired after create/update succeeds (before onClose). Not fired on delete. */
		onSuccess?: () => void;
		/** Shows a saved perspective with every control locked and nothing to save. */
		readOnly?: boolean;
		/** Whose perspective it is, shown under the title when read-only. */
		byline?: string;
	} = $props();

	const isEditMode = $derived(existingPerspective !== null);
	// The dialog's title is a plain <h2> inside the body, so give the dialog itself a name.
	const dialogName = $derived(readOnly ? 'Perspective' : isEditMode ? 'Edit perspective' : 'Add perspective');

	// Delete is offered only when the perspective provably belongs to the signed-in
	// user (userId is the session user from every caller) — whatever its privacy
	// (public, private, or any shared state added later); privacy never factors in. A perspective with a
	// missing/mismatched userID never shows the option, so no one is led to think
	// they can delete someone else's. The server enforces this independently.
	const canDelete = $derived(
		!readOnly &&
			existingPerspective !== null &&
			userId > 0 &&
			String(existingPerspective.userID ?? '') === String(userId),
	);
	let confirmingDelete = $state(false);

	// --- Core rating fields (backend-mapped) ---
	let quality = $state<number | null>(null);
	let agreement = $state<number | null>(null);
	let importance = $state<number | null>(null);
	let confidence = $state<number | null>(null);

	// Like field — 'THUMBS_UP', 'THUMBS_DOWN', or null
	type LikeValue = 'THUMBS_UP' | 'THUMBS_DOWN' | null;
	let likeValue = $state<LikeValue>(null);

	// Privacy toggle — off (PUBLIC) by default
	let isPrivate = $state(false);

	// Feel-wheel — bundled with the popover rather than lazy-loaded: a separate
	// chunk could fail to fetch after a deploy and leave the picker stuck loading.
	let feelings = $state<Feeling[]>([]);

	// Which section of the editor is on screen. The nav beside the panel names all four and
	// carries what each one holds, so nothing has to be found by scrolling.
	type SectionKey = 'ratings' | 'feelings' | 'review' | 'sharing';
	let section = $state<SectionKey>('ratings');

	// Comment (rich text HTML)
	let comment = $state('');
	let commentExpanded = $state(false);

	// Dynamic fields — tracks which rating fields are shown
	// Single source of truth: STANDARD_DIMENSIONS in comparePerspectives.ts (also used
	// by AddFieldSearch's core-field entries and Compare's getFieldLabel).
	const DEFAULT_FIELDS: string[] = STANDARD_DIMENSIONS.map((d) => d.key);
	let activeFields = $state<string[]>([...DEFAULT_FIELDS]);

	// Dynamic field values for non-core fields
	let dynamicValues = $state<Record<string, number | null>>({});

	// Mapping from field key to bindable state getter/setter
	function getFieldValue(key: string): number | null {
		switch (key) {
			case 'quality':
				return quality;
			case 'agreement':
				return agreement;
			case 'importance':
				return importance;
			case 'confidence':
				return confidence;
			default:
				return dynamicValues[key] ?? null;
		}
	}

	function setFieldValue(key: string, val: number | null) {
		switch (key) {
			case 'quality':
				quality = val;
				break;
			case 'agreement':
				agreement = val;
				break;
			case 'importance':
				importance = val;
				break;
			case 'confidence':
				confidence = val;
				break;
			default:
				dynamicValues = { ...dynamicValues, [key]: val };
				break;
		}
	}

	import { STANDARD_DIMENSIONS } from '#lib/utils/comparePerspectives.js';

	function addField(field: FieldDef) {
		// AddFieldSearch prefixes freeform entries with "custom:"; the UI label and
		// the customFields payload both use the bare name ("humor"), so strip it —
		// unless the bare name collides with a built-in rating key, in which case
		// keep the prefix so the two stay distinct. The key is always stored
		// lowercase; getFieldLabel() is the only thing that title-cases it for
		// display, so the GraphQL payload is guaranteed lowercase.
		const bare = field.key.replace(/^custom:/, '').toLowerCase();
		const key = DEFAULT_FIELDS.includes(bare) ? field.key : bare;
		if (!activeFields.includes(key)) activeFields = [...activeFields, key];
	}

	function removeField(key: string) {
		activeFields = activeFields.filter((k) => k !== key);
		if (!DEFAULT_FIELDS.includes(key)) {
			const { [key]: _, ...rest } = dynamicValues;
			dynamicValues = rest;
		} else {
			setFieldValue(key, null);
		}
	}

	// Reset state when existingPerspective changes
	$effect(() => {
		quality = existingPerspective?.quality ?? null;
		agreement = existingPerspective?.agreement ?? null;
		importance = existingPerspective?.importance ?? null;
		confidence = existingPerspective?.confidence ?? null;
		const l = existingPerspective?.like;
		likeValue = l === 'THUMBS_UP' ? 'THUMBS_UP' : l === 'THUMBS_DOWN' ? 'THUMBS_DOWN' : null;
		// Only a draft started from this same server review is restored; see reviewDraft.
		const saved = existingPerspective?.review ?? '';
		comment = readOnly ? saved : (reviewDraftRestore(saved) ?? saved);
		commentExpanded = false;
		confirmingDelete = false;
		isPrivate = String(existingPerspective?.privacy ?? '').toUpperCase() === 'PRIVATE';
		feelings = existingPerspective?.feelings ?? [];
		// Every open starts on the ratings: that is what most edits are about, and it is the
		// section a create form can finish from.
		section = 'ratings';
		// Restore dynamic fields from customFields if editing
		const cf = existingPerspective?.customFields as Record<string, number> | null;
		if (cf && Object.keys(cf).length > 0) {
			activeFields = [...DEFAULT_FIELDS, ...Object.keys(cf)];
			dynamicValues = { ...cf };
		} else {
			activeFields = [...DEFAULT_FIELDS];
			dynamicValues = {};
		}
	});

	const isMobile = useSheetHistory(() => ({ open, setOpen: (next) => (open = next), onClose }));

	// Save, delete, the review draft and the Plan follow-up all live in the module.
	const saver = usePerspectiveSave(() => ({ userId, contentId }));
	const draft = saver.draft;
	const reviewDraftRestore = (serverReview: string) => draft.restore(serverReview);
	const draftStatus = $derived(draft.status);
	const restoredFromDraft = $derived(draft.restored);
	const isPending = $derived(saver.status.busy);

	// The form the submit handler sends, kept reactive so Save can read it: a button that
	// saves nothing is disabled before the click, not explained after it.
	const formValues = $derived<PerspectiveFormValues>({
		quality,
		agreement,
		importance,
		confidence,
		like: likeValue,
		comment,
		dynamicValues,
		feelings,
		isPrivate,
	});
	const saveDisabled = $derived(!readOnly && isPerspectiveFormEmpty(formValues));

	// Closing the popover within the debounce window must not lose the last edits.
	onDestroy(() => draft.flush());

	const hasComment = $derived(hasReviewContent(comment));

	/** The nav's rows: what every section holds right now, so nothing has to be opened to be read. */
	const navSections = $derived<NavSection[]>([
		{
			key: 'ratings',
			label: 'Ratings',
			status: `${activeFields.filter((key) => getFieldValue(key) !== null).length} rated`,
			empty: likeValue === null && activeFields.every((key) => getFieldValue(key) === null),
		},
		{
			key: 'feelings',
			label: 'Feelings',
			status: `${feelings.length} added`,
			empty: feelings.length === 0,
		},
		{
			key: 'review',
			label: 'Review',
			// A restored draft is worth saying out loud on the nav, since it lives one section away.
			status: `${reviewPreviewText(comment).length.toLocaleString()} chars${restoredFromDraft ? ' · draft' : ''}`,
			empty: !hasComment,
		},
		{ key: 'sharing', label: 'Sharing', status: isPrivate ? 'Private' : 'Public', empty: false },
	]);

	// Write the pending draft now (page hidden, or the popover is closing).
	const flushPendingDraft = () => draft.flush();

	function handleCommentChange(html: string) {
		comment = html;
		draft.edit(html);
	}

	function discardDraft() {
		draft.clear();
		comment = existingPerspective?.review ?? '';
	}

	function handleDelete() {
		// Re-check at the moment of action, not just when the button rendered.
		if (!canDelete || !existingPerspective) return;
		saver.remove(existingPerspective, {
			onDeleted: () => {
				confirmingDelete = false;
				onClose();
			},
		});
	}

	// A perspective created a moment ago carries a temporary id until the server
	// replies (see perspectiveCache.ts); it can't be edited or deleted by id yet.
	const isStillSaving = $derived(saver.isStillSaving(existingPerspective));

	// Cmd/Ctrl+Enter saves from anywhere in the form, including the writing area where a bare
	// Enter starts a new paragraph, so a keyboard writer need not Tab to the Save button.
	let formEl: HTMLFormElement | undefined = $state();

	function submitOnModEnter(e: KeyboardEvent) {
		if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey) || e.isComposing) return;
		e.preventDefault();
		// The editor row sits inside the form on phones and outside it on desktop, so both carry
		// this handler; stopping here keeps a phone keypress from submitting twice.
		e.stopPropagation();
		formEl?.requestSubmit();
	}

	function handleSubmit(e: Event) {
		e.preventDefault();
		if (readOnly) return;
		const form: PerspectiveFormValues = formValues;
		// Close at once rather than waiting for the server: the cache is already patched, so the
		// change is on screen. A failed save offers Retry from the module's error handling.
		if (saver.save(form, existingPerspective, { onSaved: onSuccess }) === 'sent') onClose();
	}
</script>

{#snippet modalBody(mobile: boolean)}
	<PerspectiveEditorHeader {mobile} {readOnly} {dialogName} {contentName} {byline} />

	<!-- The nav (a rail on wide screens, segmented control on phones) beside the one panel it
	     selects. The nav is the map: each row carries what its section holds, so a section can
	     be read without being opened, and the footer never moves out of reach. -->
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -- the shortcut listens for keys bubbling from the fields inside -->
	<form
		bind:this={formEl}
		onsubmit={handleSubmit}
		onkeydown={submitOnModEnter}
		class="flex flex-col flex-1 min-h-0 overflow-hidden"
	>
		<div class={['flex flex-1 min-h-0', mobile ? 'flex-col' : 'flex-row']}>
			<PerspectiveEditorNav
				sections={navSections}
				current={section}
				onSelect={(key) => (section = key as SectionKey)}
				frame={mobile ? 'phone' : 'desktop'}
			/>

			<div
				role="tabpanel"
				id="perspective-panel-{section}"
				aria-labelledby="perspective-tab-{section}"
				tabindex="-1"
				class="flex-1 min-w-0 overflow-y-auto overscroll-contain px-5 py-4"
			>
				{#if section === 'ratings'}
					<PerspectiveRatingsPanel
						like={likeValue}
						onLike={(value) => (likeValue = value)}
						{activeFields}
						{readOnly}
						{getFieldValue}
						{setFieldValue}
						{addField}
						{removeField}
					/>
				{:else if section === 'feelings'}
					<PerspectiveFeelingsPanel bind:feelings {readOnly} />
				{:else if section === 'review'}
					{#if readOnly}
						<div class="font-slot-longform font-serif text-sm leading-relaxed flex flex-col gap-2">
							{#if hasComment}
								<SafeHtml html={comment} />
							{/if}
							{#if existingPerspective?.description}
								<p class="whitespace-pre-wrap">{existingPerspective.description}</p>
							{:else if !hasComment}
								<p class="text-muted-foreground">No written review.</p>
							{/if}
						</div>
					{:else}
						<CommentsEditor
							value={comment}
							onChange={handleCommentChange}
							minHeight={mobile ? 160 : 200}
							autofocus={!mobile}
							showPopout={true}
							expanded={commentExpanded}
							onPopout={() => (commentExpanded = !commentExpanded)}
							isMobile={mobile}
							status={draftStatus}
						/>
						{#if restoredFromDraft}
							<div
								class="mt-2 flex items-center justify-between gap-2 rounded-md border border-border bg-muted px-3 py-2 text-[12px] text-muted-foreground"
							>
								<span>Restored unsaved draft</span>
								<button type="button" class="underline hover:opacity-70" onclick={discardDraft}> Discard draft </button>
							</div>
						{/if}
					{/if}
				{:else}
					<!-- One perspective has one audience, so this panel states it in words either way. -->
					<div class="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2.5">
						<div class="flex flex-col">
							<Label for="perspective-private">Private</Label>
							<span class="text-xs text-muted-foreground">
								{isPrivate ? 'Only you can see this perspective' : 'Anyone on Perspectize can read this'}
							</span>
						</div>
						{#if !readOnly}
							<Switch id="perspective-private" bind:checked={isPrivate} aria-label="Private" />
						{/if}
					</div>
				{/if}
			</div>
		</div>

		<!-- Action buttons — extra bottom padding on mobile for home indicator -->
		<div
			class="shrink-0 flex flex-col gap-2 px-5 border-t border-border bg-background"
			style="padding-top: 14px; padding-bottom: {mobile ? 'calc(22px + env(safe-area-inset-bottom))' : '14px'};"
		>
			{#if saveDisabled}
				<p class="text-xs text-muted-foreground text-center">Add a rating, a feeling or a comment to save</p>
			{/if}
			<div class="flex gap-2.5">
				<PerspectiveActions
					{readOnly}
					{canDelete}
					{saveDisabled}
					bind:confirmingDelete
					{isPending}
					deleting={saver.status.deleting}
					{isEditMode}
					onDelete={handleDelete}
					{onClose}
				/>
			</div>
		</div>
	</form>
{/snippet}

<!-- Desktop: centered dialog -->
<!-- A reload, tab close or app switch skips onDestroy, so write the pending draft as the page hides. -->
<svelte:window onpagehide={flushPendingDraft} />
<svelte:document
	onvisibilitychange={() => {
		if (document.visibilityState === 'hidden') flushPendingDraft();
	}}
/>

{#if !isMobile.current}
	<Dialog
		bind:open
		onOpenChange={(isOpen) => {
			if (!isOpen) onClose();
		}}
	>
		<DialogContent
			class="w-[calc(100vw-2rem)] max-h-[90vh] overflow-hidden p-0 flex flex-col sm:max-w-[760px]"
			overlayClass="bg-black/45"
			aria-label={dialogName}
		>
			{@render modalBody(false)}
		</DialogContent>
	</Dialog>
{:else}
	<!-- Mobile: bottom sheet drawer -->
	<Drawer
		bind:open
		onOpenChange={(isOpen) => {
			if (!isOpen) onClose();
		}}
	>
		<DrawerContent class="max-h-[88dvh] flex flex-col p-0" aria-label={dialogName}>
			{@render modalBody(true)}
		</DrawerContent>
	</Drawer>
{/if}
