import type { ChooserCommit } from '#lib/utils/columnChooserDraft.js';
import type { ColumnLayout } from '#lib/utils/columnLayouts.js';
import { PLAN_COLUMNS, planChosenColIds, type PlanColId } from '#lib/utils/plan-grid-config.js';
import { clearPlanLayout, defaultPlanLayout, loadPlanLayout, savePlanLayout } from '#lib/utils/planColumnLayouts.js';

/** The columns the chooser offers: every one but the pinned Action and Item. */
const OFFERED = PLAN_COLUMNS.filter((c) => c.picker === 'data');

/** Same on/off for every key of either map (a missing key reads as off). */
function sameFlags(a: Record<string, boolean>, b: Record<string, boolean>): boolean {
	const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
	return [...keys].every((k) => (a[k] ?? false) === (b[k] ?? false));
}

/**
 * The Plan's column chooser. One saved layout for the Plan (planColumnLayouts.ts). The chooser edits
 * a draft while open; closing commits it here: save (or clear) the layout and bump `layoutVersion`
 * once, which the todo list query (its field set) and `chosen` (the grid's visibility) re-read. A
 * commit that matches what is stored changes nothing, so it never refetches.
 *
 * Call during component init.
 */
export function createPlanColumnChooser() {
	let open = $state(false);
	let layoutVersion = $state(0);

	const customLayout = $derived.by(() => {
		void layoutVersion;
		return loadPlanLayout() !== null;
	});

	const chosen = $derived.by((): readonly PlanColId[] => {
		void layoutVersion;
		return planChosenColIds(loadPlanLayout());
	});

	/** The offered columns as the table has them: the saved layout over the defaults. */
	function shownLayout(): ColumnLayout {
		const shown = { ...defaultPlanLayout(), ...(loadPlanLayout() ?? {}) };
		return Object.fromEntries(OFFERED.map((c) => [c.colId, shown[c.colId] ?? true]));
	}

	function commit(c: ChooserCommit) {
		const saved = loadPlanLayout();
		// Keep saved entries the chooser did not offer.
		const next = c.layout ? { ...(saved ?? {}), ...c.layout } : null;
		const same = next === null ? saved === null : saved !== null && sameFlags(next, saved);
		if (same) return;
		if (next) savePlanLayout(next);
		else clearPlanLayout();
		layoutVersion++;
	}

	return {
		get open() {
			return open;
		},
		set open(next: boolean) {
			open = next;
		},
		/** Bumps after every committed change; the todo list re-reads the layout on it. */
		get layoutVersion() {
			return layoutVersion;
		},
		get customLayout() {
			return customLayout;
		},
		/** The colIds the layout shows (pinned included); the tier may still hide some. */
		get chosen() {
			return chosen;
		},
		/** Props for ColumnPickerDialog (all but `open`). Plan has no chart columns. */
		get dialogProps() {
			return {
				groups: [{ legend: 'Columns', columns: OFFERED }],
				committed: shownLayout(),
				defaults: defaultPlanLayout(),
				customLayout,
				onCommit: commit,
			};
		},
		commit,
	};
}
