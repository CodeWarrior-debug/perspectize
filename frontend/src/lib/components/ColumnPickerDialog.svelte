<script lang="ts">
	import { untrack } from 'svelte';
	import {
		Dialog,
		DialogContent,
		DialogHeader,
		DialogTitle,
		DialogDescription,
		DialogFooter,
		Button,
	} from '#lib/components/shadcn/index.js';
	import {
		commitFrom,
		resetDraft,
		startDraft,
		toggleChart,
		toggleColumn,
		type ChooserCommit,
	} from '#lib/utils/columnChooserDraft.js';

	/** One row of the chooser: a column the user can show or hide. */
	interface ChooserColumn {
		colId: string;
		label: string;
	}

	interface Props {
		/** Two-way bound open state. */
		open?: boolean;
		/** The columns on offer, one fieldset per group, in order. */
		groups: { legend: string; columns: readonly ChooserColumn[] }[];
		/** colId → visible as the table shows it now; the draft starts from this. */
		committed?: Record<string, boolean>;
		/** colId → visible in the view's default setup; "Reset to default columns" sets the draft to this. */
		defaults?: Record<string, boolean>;
		/** True when the current view has a saved custom column setup. */
		customLayout?: boolean;
		/** colIds that offer a chart switch in the current view (empty = none). */
		chartColumns?: string[];
		/** colId → chart currently on. */
		chartFlags?: Record<string, boolean>;
		/** Called once when the chooser closes with a change (Done, Escape, × or an outside click). */
		onCommit: (c: ChooserCommit) => void;
	}

	let {
		open = $bindable(false),
		groups,
		committed = {},
		defaults = {},
		customLayout = false,
		chartColumns = [],
		chartFlags = {},
		onCommit,
	}: Props = $props();

	// Ticks and chart switches change only this draft; closing commits it.
	let baseline = untrack(() => startDraft(committed, chartFlags));
	let draft = $state(baseline);
	let hadSaved = untrack(() => customLayout);
	// True once this open spell has been committed (or the chooser starts closed).
	let finished = untrack(() => !open);
	// True once Reset is pressed in this open spell. A tick afterwards still saves nothing until the
	// panel closes, so the saved-layout hint stays off until the chooser opens again.
	let resetPressed = $state(false);

	// Opened again while mounted: start a fresh draft from what the table shows now.
	$effect.pre(() => {
		if (!open || !finished) return;
		finished = false;
		resetPressed = false;
		untrack(() => {
			baseline = startDraft(committed, chartFlags);
			hadSaved = customLayout;
			draft = baseline;
		});
	});

	/** Every way of closing ends here, once: close, then commit the draft if it changed anything. */
	function finish() {
		if (finished) return;
		finished = true;
		open = false;
		const commit = commitFrom(draft, baseline.layout, baseline.charts, hadSaved);
		if (commit) onCommit(commit);
	}

	const showsSaved = $derived(customLayout && !resetPressed);
</script>

{#snippet columnRow(col: ChooserColumn)}
	<div class="flex items-center gap-2 rounded-md hover:bg-accent">
		<label class="flex flex-1 items-center gap-3 px-2 py-1.5 text-sm">
			<input
				type="checkbox"
				class="size-4 rounded border-input accent-primary"
				checked={draft.layout[col.colId] ?? false}
				onchange={(e) => (draft = toggleColumn(draft, col.colId, e.currentTarget.checked))}
			/>
			<span>{col.label}</span>
		</label>
		{#if chartColumns.includes(col.colId)}
			{@const on = draft.charts[col.colId] ?? false}
			<button
				type="button"
				role="switch"
				aria-checked={on}
				aria-label="{col.label} chart"
				class="mr-2 rounded-full border px-2 py-0.5 text-xs {on
					? 'border-primary bg-primary text-primary-foreground'
					: 'border-border bg-secondary text-secondary-foreground hover:bg-accent'}"
				onclick={() => (draft = toggleChart(draft, col.colId, !on))}
			>
				Chart {on ? 'on' : 'off'}
			</button>
		{/if}
	</div>
{/snippet}

<Dialog bind:open onOpenChange={(next) => !next && finish()}>
	<DialogContent class="max-w-lg">
		<DialogHeader>
			<DialogTitle>Columns</DialogTitle>
			<DialogDescription>Choose which columns appear in the table.</DialogDescription>
		</DialogHeader>

		<div class="max-h-[60vh] space-y-6 overflow-y-auto py-2">
			{#each groups as group (group.legend)}
				<fieldset class="space-y-2">
					<legend class="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
						{group.legend}
					</legend>
					{#each group.columns as col (col.colId)}
						{@render columnRow(col)}
					{/each}
				</fieldset>
			{/each}
		</div>

		<div
			class="flex items-center justify-between gap-3 rounded-md px-3 py-2 text-xs {showsSaved
				? 'bg-muted font-medium text-foreground'
				: 'text-muted-foreground'}"
		>
			<p data-testid="layout-hint">
				{#if showsSaved}
					Your custom columns for this view are saved.
				{:else}
					Showing the default columns for this view. Changes apply when you close this panel.
				{/if}
			</p>
			{#if showsSaved}
				<Button
					type="button"
					variant="outline"
					size="sm"
					onclick={() => {
						draft = resetDraft(draft, defaults);
						resetPressed = true;
					}}
				>
					Reset to default columns
				</Button>
			{/if}
		</div>

		<DialogFooter>
			<Button type="button" onclick={finish}>Done</Button>
		</DialogFooter>
	</DialogContent>
</Dialog>
