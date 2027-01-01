<script lang="ts">
	/**
	 * The perspective editor's section nav: a rail inside the dialog on wide screens and a
	 * horizontally scrollable segmented control on phones. Every row carries a live status
	 * line, so a section that is not on screen still says what it holds — the rail is the map
	 * of the dialog, and the statuses are the summary.
	 *
	 * Owns no form state: the editor passes the sections and hears back which one was chosen.
	 */
	export interface NavSection {
		key: string;
		label: string;
		/** One line of state: `6 rated`, `187 chars`, `Private`, `Nothing yet`. */
		status: string;
		/** Nothing in this section yet, so the status reads as an absence. */
		empty: boolean;
	}

	let {
		sections,
		current,
		onSelect,
		frame,
	}: {
		sections: NavSection[];
		current: string;
		onSelect: (key: string) => void;
		frame: 'desktop' | 'phone';
	} = $props();

	const vertical = $derived(frame === 'desktop');

	let buttons = $state<Record<string, HTMLButtonElement | null>>({});

	/** Roving focus: the arrow keys walk the rail, Home and End jump to its ends. */
	function onKeydown(e: KeyboardEvent, index: number) {
		const back = vertical ? 'ArrowUp' : 'ArrowLeft';
		const forward = vertical ? 'ArrowDown' : 'ArrowRight';
		let next: number | null = null;
		if (e.key === back) next = (index - 1 + sections.length) % sections.length;
		else if (e.key === forward) next = (index + 1) % sections.length;
		else if (e.key === 'Home') next = 0;
		else if (e.key === 'End') next = sections.length - 1;
		if (next === null) return;
		e.preventDefault();
		const key = sections[next].key;
		onSelect(key);
		buttons[key]?.focus();
	}
</script>

<div
	role="tablist"
	aria-label="Perspective sections"
	aria-orientation={vertical ? 'vertical' : 'horizontal'}
	class={vertical
		? 'w-[212px] shrink-0 overflow-y-auto border-r border-border py-2'
		: 'flex shrink-0 gap-1.5 overflow-x-auto border-b border-border px-4 py-2 [scrollbar-width:none]'}
>
	{#each sections as section, index (section.key)}
		{@const selected = section.key === current}
		<button
			bind:this={buttons[section.key]}
			type="button"
			role="tab"
			id="perspective-tab-{section.key}"
			aria-selected={selected}
			aria-controls="perspective-panel-{section.key}"
			tabindex={selected ? 0 : -1}
			onclick={() => onSelect(section.key)}
			onkeydown={(e) => onKeydown(e, index)}
			class={[
				'text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset',
				vertical
					? 'flex min-h-[56px] w-full items-center gap-2 border-l-4 py-2 pl-3 pr-3.5'
					: 'flex min-h-11 shrink-0 flex-col justify-center gap-0.5 rounded-lg border px-3 py-1.5',
				vertical
					? selected
						? 'border-primary bg-accent'
						: 'border-transparent hover:bg-muted'
					: selected
						? 'border-primary bg-accent'
						: 'border-border',
			]}
		>
			<!-- The current section is marked by shape and weight as well as colour. On a phone the dot
			     sits only on the current chip - a row of identical dots marks nothing - and keeps its
			     box when it is not shown, so the chips stay the same height. -->
			{#if !vertical}
				<span class={['size-1.5 rounded-full', selected ? 'bg-primary' : 'bg-transparent']} aria-hidden="true"
				></span>
			{/if}
			<span class="min-w-0 {vertical ? 'flex-1' : ''}">
				<span class="block truncate text-sm {selected ? 'font-semibold' : 'font-medium'}">{section.label}</span>
				<span class="mt-0.5 block truncate text-xs tabular-nums text-muted-foreground">
					{section.empty ? '— nothing yet' : section.status}
				</span>
			</span>
			{#if vertical && selected}
				<span class="text-primary" aria-hidden="true">▸</span>
			{/if}
		</button>
	{/each}
</div>
