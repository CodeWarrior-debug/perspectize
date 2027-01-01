<script lang="ts">
	/**
	 * The perspective editor's ratings panel: the overall thumbs, the two-column rating grid
	 * and the search that adds a field to it.
	 *
	 * It is the ratings section and nothing else. It holds no saved state of its own — every
	 * value it shows comes in through getFieldValue and goes back out through setFieldValue,
	 * so the popover that owns the form stays the one place the perspective is saved, deleted
	 * or submitted from.
	 */
	import RatingInput from '#lib/components/RatingInput.svelte';
	import Thumbs from '#lib/components/Thumbs.svelte';
	import AddFieldSearch, { type FieldDef } from '#lib/components/AddFieldSearch.svelte';
	import { getFieldLabel } from '#lib/utils/comparePerspectives.js';

	let {
		like,
		activeFields,
		readOnly,
		getFieldValue,
		setFieldValue,
		addField,
		removeField,
		onLike,
	}: {
		like: 'THUMBS_UP' | 'THUMBS_DOWN' | null;
		activeFields: string[];
		readOnly: boolean;
		getFieldValue: (key: string) => number | null;
		setFieldValue: (key: string, value: number | null) => void;
		addField: (field: FieldDef) => void;
		removeField: (key: string) => void;
		onLike: (value: 'THUMBS_UP' | 'THUMBS_DOWN' | null) => void;
	} = $props();

	// The grid grows downward, so a field added from the search at its foot can land below
	// the fold with nothing on screen to say it arrived: the newest row is scrolled into view.
	// Held as state, not a plain object: Svelte warns that a `bind:this` into a non-reactive
	// record is a binding it will not track.
	let fieldRefs: Record<string, HTMLDivElement> = $state({});
	// -1 until the first run records the fields already on screen, so mounting scrolls nothing.
	let shownCount = -1;

	$effect(() => {
		const grew = shownCount >= 0 && activeFields.length > shownCount;
		shownCount = activeFields.length;
		if (!grew) return;
		const added = activeFields[activeFields.length - 1];
		// The new row's element is bound during the same flush this effect runs in, and this
		// effect can run first, so the scroll waits a microtask for the binding to land.
		queueMicrotask(() => fieldRefs[added]?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' }));
	});
</script>

<div class="flex flex-col gap-3.5">
	<div class="flex items-center gap-1.5 flex-shrink-0 flex-col">
		<span class="font-sans text-[11px] font-medium text-muted-foreground uppercase tracking-[0.06em]"> Overall </span>
		<!-- A disabled fieldset takes the thumbs out of the tab order with the whole panel, so a
		     read-only perspective cannot be changed by keyboard. -->
		<fieldset disabled={readOnly} class="contents">
			<Thumbs value={like} onChange={(val) => onLike(val)} size="md" />
		</fieldset>
	</div>

	<div class="grid grid-cols-2 gap-3">
		{#each activeFields as fieldKey (fieldKey)}
			<div class="relative" bind:this={fieldRefs[fieldKey]}>
				<RatingInput
					label={getFieldLabel(fieldKey)}
					name={fieldKey}
					bind:value={() => getFieldValue(fieldKey), (v) => setFieldValue(fieldKey, v)}
					compact
					trackWidth={110}
					{readOnly}
					onRemove={() => removeField(fieldKey)}
				/>
			</div>
		{/each}
	</div>

	{#if !readOnly}
		<AddFieldSearch addedKeys={activeFields} onAdd={addField} placeholder="Add a field — e.g. clarity" dense />
	{/if}
</div>
