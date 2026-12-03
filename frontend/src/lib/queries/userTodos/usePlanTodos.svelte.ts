import { useQueryClient } from '@tanstack/svelte-query';
import type { GridApi, IRowNode } from '@ag-grid-community/core';
import { graphqlRequest } from '../client';
import { useMe } from '../users/useMe.svelte';
import { MY_TODOS_BY_CONTENT, type ListPlanTodo, type MyTodosByContentResponse } from './myTodosByContent';
import { PlanTodoCache, planSortOrFilterActive, type FetchPlanTodos } from './planTodoCache';
import { setPlanTodoReader } from './planTodoReader';
import { PLAN_COLUMN_IDS } from '#lib/utils/libraryColumns/columnsPlan.js';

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
}

export function usePlanTodos(source: () => PlanTodosSource) {
	const queryClient = useQueryClient();
	const me = useMe();
	let cache = $state.raw<PlanTodoCache | null>(null);

	// One cache per signed-in viewer. Its single subscription is torn down with the viewer or the page.
	$effect(() => {
		const viewer = me.me;
		if (!viewer) return;
		const next = new PlanTodoCache({
			queryClient,
			viewerId: Number(viewer.id),
			fetchTodos: fetchPlanTodos,
			onChanged: (ids) => refreshRows(ids),
			onError: (error) => console.error('Loading plan todos failed', error),
		});
		cache = next;
		setPlanTodoReader((id) => next.read(id));
		return () => {
			next.dispose();
			if (cache === next) cache = null;
			setPlanTodoReader(null);
		};
	});

	// Request the loaded rows that have no fresh entry. Keyed on the rows, the flag and the cache, so a
	// row change or a column toggle re-runs it, and a fill that writes entries does not.
	$effect(() => {
		const current = cache;
		const { rows, shown } = source();
		if (!current || !shown) return;
		current.ensure(rows.map((row) => Number(row.id)));
	});

	function refreshRows(ids: number[]): void {
		const grid = source().api;
		if (!grid) return;
		const rowNodes = ids
			.map((id) => grid.getRowNode(String(id)))
			.filter((node): node is IRowNode => node !== undefined);
		if (rowNodes.length > 0) grid.refreshCells({ rowNodes, columns: [...PLAN_COLUMN_IDS], force: true });
		if (planSortOrFilterActive(grid)) {
			grid.onSortChanged();
			grid.onFilterChanged();
		}
	}
}
