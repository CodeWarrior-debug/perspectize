<script lang="ts">
	/**
	 * The perspective editor's feelings panel: the feel wheel and the one line that says what
	 * it is for.
	 *
	 * It is the feelings section and nothing else — the wheel picks, un-picks and rates a
	 * feeling by itself, so there is no separate add control. The feelings bind straight
	 * through to the popover, which owns the form, the draft and the save.
	 */
	import FeelWheel, { type Feeling } from '#lib/components/FeelWheel.svelte';

	let { feelings = $bindable(), readOnly }: { feelings: Feeling[]; readOnly: boolean } = $props();
</script>

<div class="flex flex-col gap-3">
	<!-- Shown only while the wheel is empty: once something is picked the wheel and its
	     ratings say what to do next. -->
	{#if !readOnly && feelings.length === 0}
		<p class="text-xs text-muted-foreground">Pick what it left you feeling — up to 10.</p>
	{/if}

	<div class="rounded-md border border-border p-3" data-testid="feelings-panel">
		<FeelWheel bind:value={feelings} {readOnly} />
	</div>
</div>
