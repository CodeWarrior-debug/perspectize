import type { GridApi } from '@ag-grid-community/core';
import { toast } from 'svelte-sonner';
import type { ContentItem } from '#lib/queries/content/index.js';
import { sameFlags, type ChooserCommit } from '#lib/utils/columnChooserDraft.js';
import { loadChartFlags } from '#lib/utils/columnChartSettings.js';
import { COLUMN_VIEW_LABEL, clearLayout, loadLayout, saveLayout, type ColumnLayout } from '#lib/utils/columnLayouts.js';
import type { ColumnView } from '#lib/utils/grid-config.js';
import type { GridHandle } from '#lib/utils/gridHandle.svelte.js';
import { DATA_COLUMNS, INTERNAL_COLUMNS, togglableColIds } from '#lib/utils/libraryColumns/index.js';

/** Shows and hides the grid's columns to match a layout (colId -> visible). */
export function applyLayout(api: GridApi, layout: ColumnLayout) {
	const entries = Object.entries(layout);
	api.setColumnsVisible(
		entries.filter(([, v]) => v).map(([c]) => c),
		true,
	);
	api.setColumnsVisible(
		entries.filter(([, v]) => !v).map(([c]) => c),
		false,
	);
}

/** Only the colIds in `allowed`. */
function pick(layout: ColumnLayout, allowed: readonly string[]): ColumnLayout {
	return Object.fromEntries(allowed.map((colId) => [colId, layout[colId] ?? false]));
}

/**
 * The Library's column chooser. Each column view (Movie, or the general set; see columnLayouts.ts)
 * keeps its own saved setup in localStorage once the user changes a column. The chooser edits a
 * draft while open; closing commits it here: save (or clear) the layout, apply it to the grid, store
 * the chart switches, and bump `layoutVersion` once, which the list query (its field set), the
 * grid's visibility effect and the chart buttons all re-read.
 *
 * Call during component init. Every dependency is a getter, read only when used.
 */
export function createLibraryColumnChooser(deps: {
	grid: GridHandle<ContentItem>;
	/** The current column view. */
	view: () => ColumnView;
	/** The view's default layout at the current tier (defaultLayout). */
	defaults: () => ColumnLayout;
	isAdmin: () => boolean;
	charts: () => {
		pickerColumns: string[];
		pickerFlags: Record<string, boolean>;
		setFlags: (flags: Record<string, boolean>) => void;
	};
}) {
	let open = $state(false);
	let layoutVersion = $state(0);

	const customLayout = $derived.by(() => {
		void layoutVersion;
		return loadLayout(deps.view()) !== null;
	});

	/** The layout the grid shows: the saved one over the view's defaults (planColumnSwitch). */
	function shownLayout(): ColumnLayout {
		return { ...deps.defaults(), ...(loadLayout(deps.view()) ?? {}) };
	}

	function commit(c: ChooserCommit) {
		const view = deps.view();
		const saved = loadLayout(view);
		// Keep saved entries the chooser did not offer (e.g. Internal columns for a non-admin).
		const next = c.layout === undefined ? saved : c.layout === null ? null : { ...(saved ?? {}), ...c.layout };
		const layoutSame = next === null ? saved === null : saved !== null && sameFlags(next, saved);
		const chartsSame = sameFlags(c.charts, loadChartFlags());
		if (layoutSame && chartsSame) return;
		if (!layoutSame) {
			if (next) saveLayout(view, next);
			else clearLayout(view);
			const api = deps.grid.live();
			if (api) applyLayout(api, shownLayout());
		}
		if (!chartsSame) deps.charts().setFlags(c.charts);
		layoutVersion++;
	}

	// Recomputed when a commit bumps layoutVersion or a getter it reads changes (view, tier, admin,
	// charts), not on every read: the stored layout is read from localStorage here.
	const dialogProps = $derived.by(() => {
		void layoutVersion;
		const allowed = togglableColIds(deps.isAdmin());
		const charts = deps.charts();
		return {
			groups: [
				{ legend: 'Columns', columns: DATA_COLUMNS },
				...(deps.isAdmin() ? [{ legend: 'Internal', columns: INTERNAL_COLUMNS }] : []),
			],
			committed: pick(shownLayout(), allowed),
			defaults: pick(deps.defaults(), allowed),
			customLayout,
			chartColumns: charts.pickerColumns,
			chartFlags: charts.pickerFlags,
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
		/** Bumps after every committed change; the list and the visibility effect re-read the layout on it. */
		get layoutVersion() {
			return layoutVersion;
		},
		get customLayout() {
			return customLayout;
		},
		/** Props for ColumnPickerDialog (all but `open`). */
		get dialogProps() {
			return dialogProps;
		},
		commit,
		/** colId -> visible as the live grid has it, for the togglable columns; `{}` with no grid. */
		currentVisibility(): ColumnLayout {
			const api = deps.grid.api;
			if (!api) return {};
			const allowed = new Set(togglableColIds(deps.isAdmin()));
			const out: ColumnLayout = {};
			for (const s of api.getColumnState()) if (s.colId && allowed.has(s.colId)) out[s.colId] = !s.hide;
			return out;
		},
		/** After a switch of column view: offer the previous columns back, or the chooser. */
		showSwitchToast(view: ColumnView, previous: ColumnLayout) {
			toast.warning(`Showing ${COLUMN_VIEW_LABEL[view]}`, {
				id: 'column-view-switch',
				action: {
					label: 'Revert',
					onClick: () => {
						saveLayout(view, previous);
						layoutVersion++;
					},
				},
				cancel: { label: 'Choose columns', onClick: () => (open = true) },
			});
		},
	};
}
