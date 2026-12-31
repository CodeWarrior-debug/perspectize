/**
 * The state a cell tooltip popover renders. Lives outside `CellPopover.svelte` so the
 * hover controller in `tooltipHover.ts` (non-component code) can build it without importing a component.
 */
export interface PopoverState {
	anchor: HTMLElement;
	mode: 'single' | 'multi';
	text: string;
	copy: string | null;
	items: string[];
	/** Text copied per item (parallel to `items`); falls back to the item label. */
	copyValues?: string[];
}
