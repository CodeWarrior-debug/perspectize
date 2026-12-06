import { sameFlags, type ChooserCommit } from '#lib/utils/columnChooserDraft.js';
import type { ColumnLayout } from '#lib/utils/columnLayouts.js';
import { PLAN_COLUMNS, planChosenColIds, type PlanColId } from '#lib/utils/plan-grid-config.js';
import { clearPlanLayout, defaultPlanLayout, loadPlanLayout, savePlanLayout } from '#lib/utils/planColumnLayouts.js';

/** The columns the chooser offers: every one but the pinned Action and Item. */
const OFFERED = PLAN_COLUMNS.filter((c) => c.picker === 'data');

/**
 * The Plan's column chooser. One saved layout for the Plan (planColumnLayouts.ts). The chooser edits
 * a draft while open. Closing commits a layout for the query and grid to use immediately, then
 * saves it for the next visit when storage is available. An unchanged layout never refetches.
 *
 * Call during component init.
 */
export function createPlanColumnChooser() {
	let open = $state(false);
	let layoutVersion = $state(0);
	let layout = $state.raw(loadPlanLayout());

	const customLayout = $derived(layout !== null);

	const chosen: readonly PlanColId[] = $derived(planChosenColIds(layout));

	/** The offered columns as the table has them: the saved layout over the defaults. */
	function shownLayout(): ColumnLayout {
		const shown = { ...defaultPlanLayout(), ...(layout ?? {}) };
		return Object.fromEntries(OFFERED.map((c) => [c.colId, shown[c.colId] ?? true]));
	}

	function commit(c: ChooserCommit) {
		if (c.layout === undefined) return;
		const saved = layout;
		// Keep saved entries the chooser did not offer.
		const next = c.layout ? { ...(saved ?? {}), ...c.layout } : null;
		const same = next === null ? saved === null : saved !== null && sameFlags(next, saved);
		if (same) return;
		layout = next;
		if (next) savePlanLayout(next);
		else clearPlanLayout();
		layoutVersion++;
	}

	const dialogProps = $derived.by(() => {
		return {
			groups: [{ legend: 'Columns', columns: OFFERED }],
			committed: shownLayout(),
			defaults: defaultPlanLayout(),
			customLayout,
			onCommit: commit,
		};
	});

	return {
		get open() {
			return open;
		},
		set open(next: boolean) {
			open = next;
		},
		get layout() {
			return layout;
		},
		/** Bumps after every committed change. */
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
			return dialogProps;
		},
		commit,
	};
}
