import { describe, it, expect, vi, afterEach } from 'vitest';
import { hashKey } from '@tanstack/svelte-query';
import type { GridApi } from '@ag-grid-community/core';
import { createLibraryViewState, FILTER_DEBOUNCE_MS } from '#lib/components/library/libraryViewState.svelte.js';
import { libraryListRequest } from '#lib/queries/content/libraryList.js';
import { refreshPlanRows } from '#lib/queries/userTodos/planRowRefresh.js';

type ColumnState = { colId: string; sort?: 'asc' | 'desc' | null; sortIndex?: number };

/**
 * A grid stub whose sort and filter events are wired to the view state the way ContentLibrary wires them
 * (onSortChanged -> sortsFromGrid, onFilterChanged -> gridFilterChanged). Any refresh that fires one of
 * those events reaches the view state, so the navigate and resetCursors spies would see it.
 */
function setup(search: string, columnState: ColumnState[]) {
	const navigations: string[] = [];
	let urlSearch = search;
	const resetCursors = vi.fn();
	const view = createLibraryViewState({
		url: {
			search: () => urlSearch,
			pathname: () => '/content-library',
			navigate: (href: string) => {
				navigations.push(href);
				urlSearch = href.replace(/^\?/, '');
			},
		},
		resetCursors,
	});
	const filterModel: Record<string, unknown> = {};
	const sorted = columnState
		.filter((c) => c.sort)
		.map((c) => ({ col: c.colId, dir: c.sort === 'asc' ? ('asc' as const) : ('desc' as const) }));
	const onSortChanged = vi.fn(() => view.sortsFromGrid(sorted));
	const onFilterChanged = vi.fn(() => view.gridFilterChanged(filterModel));
	const refreshCells = vi.fn();
	const refreshClientSideRowModel = vi.fn();
	const grid = {
		getRowNode: (id: string) => ({ id }),
		refreshCells,
		refreshClientSideRowModel,
		getColumnState: () => columnState,
		getFilterModel: () => filterModel,
		onSortChanged,
		onFilterChanged,
	} as unknown as GridApi;
	return {
		view,
		grid,
		navigations,
		resetCursors,
		refreshCells,
		refreshClientSideRowModel,
		onSortChanged,
		onFilterChanged,
	};
}

afterEach(() => {
	vi.useRealTimers();
});

describe('refreshPlanRows in "All Items" (paged)', () => {
	// The server orders paged rows, so the grid's sort state is the server sort plus any plan column sort.
	const pagedColumns: ColumnState[] = [
		{ colId: 'updatedAt', sort: 'desc', sortIndex: 0 },
		{ colId: 'planDue', sort: 'asc', sortIndex: 1 },
	];

	it('redraws the plan cells without firing the sort or filter events', () => {
		const h = setup('mode=all', pagedColumns);
		refreshPlanRows(h.grid, [1, 2], 'all');
		expect(h.refreshCells).toHaveBeenCalledTimes(1);
		expect(h.onSortChanged).not.toHaveBeenCalled();
		expect(h.onFilterChanged).not.toHaveBeenCalled();
		expect(h.refreshClientSideRowModel).not.toHaveBeenCalled();
	});

	it('leaves the URL, the cursor stack and the list request key unchanged', () => {
		vi.useFakeTimers();
		const h = setup('mode=all', pagedColumns);
		const keyBefore = hashKey(libraryListRequest(h.view.params, null).queryKey);
		refreshPlanRows(h.grid, [1, 2], 'all');
		vi.advanceTimersByTime(FILTER_DEBOUNCE_MS);
		expect(h.navigations).toEqual([]);
		expect(h.resetCursors).not.toHaveBeenCalled();
		expect(hashKey(libraryListRequest(h.view.params, null).queryKey)).toBe(keyBefore);
	});
});

describe('refreshPlanRows in "Loaded"', () => {
	it('re-runs the client filter and sort when a plan column is sorted, without firing the sort event', () => {
		vi.useFakeTimers();
		const h = setup('mode=loaded', [{ colId: 'planDue', sort: 'asc', sortIndex: 0 }]);
		refreshPlanRows(h.grid, [1, 2], 'loaded');
		vi.advanceTimersByTime(FILTER_DEBOUNCE_MS);
		expect(h.refreshClientSideRowModel).toHaveBeenCalledWith('filter');
		expect(h.onSortChanged).not.toHaveBeenCalled();
		expect(h.onFilterChanged).not.toHaveBeenCalled();
		expect(h.navigations).toEqual([]);
	});

	it('skips the client re-run when no plan column is sorted or filtered', () => {
		const h = setup('mode=loaded', [{ colId: 'updatedAt', sort: 'desc', sortIndex: 0 }]);
		refreshPlanRows(h.grid, [1], 'loaded');
		expect(h.refreshClientSideRowModel).not.toHaveBeenCalled();
	});
});
