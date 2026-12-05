import type { GridApi, IRowNode } from '@ag-grid-community/core';
import { PLAN_COLUMN_IDS } from '#lib/utils/libraryColumns/columnsPlan.js';
import { planSortOrFilterActive } from './planTodoCache';

/**
 * Redraws the plan cells of the rows whose todos changed. In "Loaded" mode, when a plan column is sorted
 * or filtered, the grid's client-side filter and sort run again (the filter step cascades into sort) so
 * the rows land in order. Paged rows are ordered by the server, so that re-run is skipped there.
 *
 * The re-run is the grid's own client-side step, so it fires no sortChanged or filterChanged event. The
 * Library view state never hears it, so a fill cannot write the URL, reset the cursor stack or change the
 * list key.
 */
export function refreshPlanRows(grid: GridApi, ids: number[], mode: 'all' | 'loaded'): void {
	const rowNodes = ids.map((id) => grid.getRowNode(String(id))).filter((node): node is IRowNode => node !== undefined);
	if (rowNodes.length > 0) grid.refreshCells({ rowNodes, columns: [...PLAN_COLUMN_IDS], force: true });
	if (mode === 'loaded' && planSortOrFilterActive(grid)) grid.refreshClientSideRowModel('filter');
}
