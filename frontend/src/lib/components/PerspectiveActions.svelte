<script lang="ts">
	/** The perspective window's button bar: Close when read-only; else delete, cancel and save. */
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import { Button } from '#lib/components/shadcn/index.js';

	let {
		readOnly,
		canDelete,
		confirmingDelete = $bindable(),
		isPending,
		deleting,
		isEditMode,
		/** True while the form holds nothing to save, so the primary button stays off. */
		saveDisabled = false,
		onDelete,
		onClose,
	}: {
		readOnly: boolean;
		canDelete: boolean;
		confirmingDelete: boolean;
		isPending: boolean;
		deleting: boolean;
		isEditMode: boolean;
		saveDisabled?: boolean;
		onDelete: () => void;
		onClose: () => void;
	} = $props();
</script>

{#if readOnly}
	<Button
		type="button"
		variant="outline"
		size="default"
		onclick={() => onClose()}
		aria-label="Close perspective"
		class="flex-1"
	>
		Close
	</Button>
{:else if canDelete && confirmingDelete}
	<div class="flex flex-1 flex-col gap-2.5" role="alertdialog" aria-labelledby="perspective-delete-confirm">
		<p id="perspective-delete-confirm" class="text-sm text-center">Delete this perspective? This can't be undone.</p>
		<div class="flex gap-2.5">
			<Button
				type="button"
				variant="outline"
				size="default"
				onclick={() => (confirmingDelete = false)}
				disabled={isPending}
				class="flex-1"
			>
				Keep it
			</Button>
			<Button type="button" variant="destructive" size="default" onclick={onDelete} disabled={isPending} class="flex-1">
				{deleting ? 'Deleting...' : 'Delete'}
			</Button>
		</div>
	</div>
{:else}
	{#if canDelete}
		<Button
			type="button"
			variant="outline"
			size="default"
			onclick={() => (confirmingDelete = true)}
			disabled={isPending}
			aria-label="Delete perspective"
			title="Delete perspective"
			class="shrink-0 text-destructive hover:text-destructive"
		>
			<Trash2Icon class="size-4" />
		</Button>
	{/if}
	<Button type="button" variant="outline" size="default" onclick={() => onClose()} disabled={isPending} class="flex-1">
		Cancel
	</Button>
	<Button type="submit" size="default" disabled={isPending || saveDisabled} class="flex-1">
		{#if isPending}
			{isEditMode ? 'Saving...' : 'Adding...'}
		{:else}
			Save perspective
		{/if}
	</Button>
{/if}
