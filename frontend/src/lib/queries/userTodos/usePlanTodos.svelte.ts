import { untrack } from 'svelte';
import { useQueryClient } from '@tanstack/svelte-query';
import type { GridApi } from '@ag-grid-community/core';
import { graphqlRequest } from '../client';
import { MY_TODOS_BY_CONTENT, type ListPlanTodo, type MyTodosByContentResponse } from './myTodosByContent';
import { PlanTodoCache, type FetchPlanTodos } from './planTodoCache';
import { refreshPlanRows } from './planRowRefresh';
import { setPlanTodoReader } from './planTodoReader';

const fetchPlanTodos: FetchPlanTodos = async (contentIds) => {
	const data = await graphqlRequest<MyTodosByContentResponse>(MY_TODOS_BY_CONTENT, { contentIds });
	const byId = new Map<number, ListPlanTodo[]>();
	for (const { content, ...todo } of data.myTodosByContent) {
		if (!content) continue;
		const id = Number(content.id);
		byId.set(id, [...(byId.get(id) ?? []), todo]);
	}
	return byId;
};

/**
 * The Plan columns' data for the Library. `shown` says whether a plan column is visible, `rows` are the
 * loaded rows, `api` is the grid. While shown and signed in, the loaded rows' plan entries are filled
 * (one batched call for the ones missing), and each batch refreshes only the rows that changed.
 *
 * The cells and the export read the cache through readPlanTodos (set here), so no row carries the todos.
 */
export interface PlanTodosSource {
	/** Whether a plan column is visible. */
	shown: boolean;
	/** The loaded rows. */
	rows: readonly { id: string | number }[];
	/** The grid, once it exists. */
	api: GridApi | null | undefined;
	/** The Library's data mode. Only "Loaded" re-runs the client sort and filter after a fill. */
	mode: 'all' | 'loaded';
}

export function usePlanTodos(source: () => PlanTodosSource, getViewerId: () => number | null) {
	const queryClient = useQueryClient();
	let active = $state.raw<{ viewerId: number; cache: PlanTodoCache } | null>(null);
	let cacheRevision = $state(0);
	let modelRevision = $state(0);

	// One cache per signed-in viewer. Its subscriptions are torn down with the viewer or the page.
	$effect(() => {
		const viewerId = getViewerId();
		if (viewerId === null) return;
		const next = new PlanTodoCache({
			queryClient,
			viewerId,
			fetchTodos: fetchPlanTodos,
			onChanged: (ids) => {
				cacheRevision++;
				const { api, mode } = source();
				if (api && !api.isDestroyed()) refreshPlanRows(api, ids, mode);
			},
			onError: (error) => console.error('Loading plan todos failed', error),
		});
		active = { viewerId, cache: next };
		setPlanTodoReader((id) => next.read(id));
		return () => {
			next.dispose();
			active = null;
			setPlanTodoReader(null);
			untrack(() => {
				const { api, mode, rows } = source();
				if (api && !api.isDestroyed())
					refreshPlanRows(
						api,
						rows.map((row) => Number(row.id)),
						mode,
					);
			});
		};
	});

	$effect(() => {
		const current = active?.cache;
		const { rows, shown, api, mode } = source();
		const ids = shown ? rows.map((row) => Number(row.id)) : [];
		current?.setDisplayedRows(ids);
		// A different reader can supply fresh cached data without a write to notify the grid.
		if (current && api && !api.isDestroyed() && shown) untrack(() => refreshPlanRows(api, ids, mode));
	});

	function missingSpreadsheetRows(): number[] | null {
		const { shown, api } = source();
		const viewerId = getViewerId();
		if (!shown || viewerId === null) return [];
		if (!api || api.isDestroyed() || !active || active.viewerId !== viewerId) return null;
		// Both the set of displayed rows and the cache can change without a new list response.
		modelRevision;
		cacheRevision;
		const { cache } = active;
		const missing: number[] = [];
		api.forEachNodeAfterFilterAndSort(({ data }) => {
			if (data && cache.read(Number(data.id)) === undefined) missing.push(Number(data.id));
		});
		return missing;
	}

	return {
		modelUpdated() {
			modelRevision++;
		},
		get spreadsheetReady() {
			return missingSpreadsheetRows()?.length === 0;
		},
		retrySpreadsheetRows() {
			const missing = missingSpreadsheetRows();
			if (missing?.length) active?.cache.ensure(missing);
		},
	};
}
