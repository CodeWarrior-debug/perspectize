<script lang="ts">
	import { Button } from '#lib/components/shadcn/index.js';
	import type { ImportSource } from '#lib/queries/imports/index.js';
	import type { SetImportItemLabelsResult } from '#lib/queries/imports/labels.js';
	import { useSetImportItemLabels } from '#lib/queries/imports/useSetImportItemLabels.js';
	import { ImportFileError } from '#lib/utils/importFile.js';
	import { importErrorMessage } from '#lib/utils/import-sheet.js';
	import { parseLabelsFile } from '#lib/utils/labelsFile.js';

	let { jobId, sources, isAdmin }: { jobId: string; sources: ImportSource[]; isAdmin: boolean } = $props();

	const setLabels = useSetImportItemLabels();
	// Labels are keyed by the external ids of a file's rows, so only a staged file takes them.
	const fileSource = $derived(sources.find((s) => s.sourceType === 'CANDIDATE_FILE'));
	let fileInput = $state<HTMLInputElement | null>(null);
	let error = $state<string | null>(null);
	let result = $state<SetImportItemLabelsResult | null>(null);

	const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

	async function onFileChosen(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file || !fileSource) return;
		error = null;
		result = null;
		let items;
		try {
			items = parseLabelsFile(await file.text());
		} catch (err) {
			error = err instanceof ImportFileError ? err.message : "Couldn't read that file.";
			return;
		}
		setLabels.mutate(
			{ jobId, sourceId: fileSource.id, items },
			{
				onSuccess: (data) => (result = data.setImportItemLabels),
				onError: (err) => (error = importErrorMessage(err)),
			},
		);
	}
</script>

{#if isAdmin && fileSource}
	<div class="flex flex-col gap-1">
		<div>
			<Button type="button" variant="outline" disabled={setLabels.isPending} onclick={() => fileInput?.click()}>
				{setLabels.isPending ? 'Setting labels…' : 'Set labels from file'}
			</Button>
			<input
				bind:this={fileInput}
				type="file"
				accept=".json,application/json"
				class="sr-only"
				aria-label="Choose a labels file"
				onchange={onFileChosen}
			/>
		</div>
		{#if result}
			<p role="status" class="text-muted-foreground text-sm">
				Labels set on {count(result.itemsUpdated, 'row')} and {count(result.pagesUpdated, 'imported page')}.
				{#if result.unknownExternalIds.length > 0}
					{count(result.unknownExternalIds.length, 'entry', 'entries')} matched no row.
				{/if}
			</p>
		{/if}
		{#if error}
			<p role="alert" class="text-destructive text-sm">{error}</p>
		{/if}
	</div>
{/if}
