/**
 * columnChooserDraft — the column chooser's ticks while it is open. Ticking changes only the draft;
 * closing the chooser turns the draft into one commit (or none when nothing changed). Pure: every
 * function returns new objects and never mutates its inputs.
 */

/** colId -> visible (`layout`) and colId -> chart on (`charts`); `reset` = "Reset to default columns" pressed. */
export interface ChooserDraft {
	layout: Record<string, boolean>;
	charts: Record<string, boolean>;
	reset: boolean;
}

/** What closing the chooser applies. `layout: null` clears the saved layout; an omitted layout leaves it unchanged. */
export type ChooserCommit = { layout?: Record<string, boolean> | null; charts: Record<string, boolean> };

export function startDraft(committed: Record<string, boolean>, charts: Record<string, boolean>): ChooserDraft {
	return { layout: { ...committed }, charts: { ...charts }, reset: false };
}

/** A tick or untick; a later change after Reset makes the draft an ordinary custom layout again. */
export function toggleColumn(d: ChooserDraft, colId: string, on: boolean): ChooserDraft {
	return { ...d, layout: { ...d.layout, [colId]: on }, reset: false };
}

export function toggleChart(d: ChooserDraft, colId: string, on: boolean): ChooserDraft {
	return { ...d, charts: { ...d.charts, [colId]: on } };
}

export function resetDraft(d: ChooserDraft, defaults: Record<string, boolean>): ChooserDraft {
	return { ...d, layout: { ...defaults }, reset: true };
}

/** Saved layouts inherit defaults for missing keys, unlike chart flags. */
export function sameSavedLayout(a: Record<string, boolean> | null, b: Record<string, boolean> | null): boolean {
	if (a === b) return true;
	if (a === null || b === null) return false;
	const keys = Object.keys(a);
	return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && a[key] === b[key]);
}

/** Same on/off for every key of either map (a missing key reads as off). */
export function sameFlags(a: Record<string, boolean>, b: Record<string, boolean>): boolean {
	const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
	for (const k of keys) if ((a[k] ?? false) !== (b[k] ?? false)) return false;
	return true;
}

/**
 * The commit for a closing chooser, or null when nothing changed. A Reset on a view with a saved
 * layout clears it; a chart-only change leaves the layout untouched.
 */
export function commitFrom(
	d: ChooserDraft,
	committed: Record<string, boolean>,
	charts: Record<string, boolean>,
	hadSaved: boolean,
): ChooserCommit | null {
	const chartsChanged = !sameFlags(d.charts, charts);
	if (d.reset && hadSaved) return { layout: null, charts: { ...d.charts } };
	const layoutChanged = !d.reset && !sameFlags(d.layout, committed);
	if (layoutChanged) return { layout: { ...d.layout }, charts: { ...d.charts } };
	if (!chartsChanged) return null;
	return { charts: { ...d.charts } };
}
