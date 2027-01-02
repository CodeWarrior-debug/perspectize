import type { ColumnLayout } from './columnLayouts';
import { PLAN_COLUMNS } from './plan-grid-config';

/**
 * planColumnLayouts — the Plan table's saved column layout.
 *
 * One layout for Plan: table and list mode show the same columns. It is kept in localStorage so it
 * survives a refresh; corrupt or blocked storage falls back to the default (every column on). The
 * responsive tier still hides narrow-screen columns on top of the layout.
 */

export const PLAN_COLUMN_LAYOUT_KEY = 'perspectize:planColumns:v1';

function isLayout(value: unknown): value is ColumnLayout {
	return (
		typeof value === 'object' &&
		value !== null &&
		!Array.isArray(value) &&
		Object.values(value).every((v) => typeof v === 'boolean')
	);
}

/** The saved layout, or null when there is none, it is not a layout, or storage fails. */
export function loadPlanLayout(): ColumnLayout | null {
	try {
		const raw = localStorage.getItem(PLAN_COLUMN_LAYOUT_KEY);
		if (!raw) return null;
		const parsed: unknown = JSON.parse(raw);
		return isLayout(parsed) ? parsed : null;
	} catch {
		return null;
	}
}

export function savePlanLayout(layout: ColumnLayout): void {
	try {
		localStorage.setItem(PLAN_COLUMN_LAYOUT_KEY, JSON.stringify(layout));
	} catch {
		// localStorage unavailable (private browsing, quota): the table still works, the layout just isn't remembered.
	}
}

export function clearPlanLayout(): void {
	try {
		localStorage.removeItem(PLAN_COLUMN_LAYOUT_KEY);
	} catch {
		// As above: nothing was remembered to clear.
	}
}

/** The default layout: every column the chooser offers, shown. Pinned columns are not part of a layout. */
export function defaultPlanLayout(): ColumnLayout {
	return Object.fromEntries(PLAN_COLUMNS.filter((c) => c.picker === 'data').map((c) => [c.colId, true]));
}
