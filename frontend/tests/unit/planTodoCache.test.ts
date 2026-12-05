/**
 * Cache contract for the Plan columns' per-row todos, on a real QueryClient. The fill requests only the
 * rows with no fresh entry, in one batch per tick and at most MY_TODOS_BY_CONTENT_MAX_IDS ids per call;
 * a todo mutation refetches only its own row; and the Library list key is never touched.
 */
import { describe, it, expect, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import {
	PLAN_TODOS_GC_TIME_MS,
	PLAN_TODOS_STALE_TIME_MS,
	PlanTodoCache,
	planSortOrFilterActive,
} from '#lib/queries/userTodos/planTodoCache.js';
import { readPlanTodos, setPlanTodoReader } from '#lib/queries/userTodos/planTodoReader.js';
import {
	invalidateAllMyTodos,
	invalidateMyTodosForContents,
	planEntryContentId,
	type ListPlanTodo,
} from '#lib/queries/userTodos/myTodosByContent.js';
import { queryKeys } from '#lib/queries/keys.js';

const VIEWER = 7;

function todo(contentId: number, label = 'Read'): ListPlanTodo {
	return {
		id: String(contentId * 10),
		action: { label },
		priority: null,
		status: 'NOT_STARTED',
		percentComplete: 0,
		dueDate: null,
		list: null,
		listPosition: null,
	};
}

/** Even rows have one todo; odd rows have none (so the fill caches []). */
function evenRowsFetch(requests: number[][]) {
	return vi.fn(async (ids: number[]) => {
		requests.push([...ids]);
		return new Map(ids.filter((id) => id % 2 === 0).map((id) => [id, [todo(id)]]));
	});
}

function setup(maxIds?: number) {
	const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const requests: number[][] = [];
	const fetchTodos = evenRowsFetch(requests);
	const onChanged = vi.fn();
	const onError = vi.fn();
	const cache = new PlanTodoCache({ queryClient, viewerId: VIEWER, fetchTodos, onChanged, onError, maxIds });
	return { queryClient, requests, fetchTodos, onChanged, onError, cache };
}

/** Lets queued microtasks, the cache's notify scheduler and resolved fetches run. */
async function settle() {
	for (let i = 0; i < 4; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

const entry = (contentId: number) => queryKeys.myTodosByContent.entry(VIEWER, contentId);

describe('PlanTodoCache fill', () => {
	it('requests only the rows with no entry, and never a cached row again', async () => {
		const { queryClient, requests, cache } = setup();
		queryClient.setQueryData(entry(2), [todo(2, 'seeded')]);

		cache.ensure([1, 2, 3]);
		await settle();

		expect(requests).toEqual([[1, 3]]);
		expect(cache.read(2)?.[0]?.action.label).toBe('seeded');
		expect(cache.read(1)).toEqual([]);

		cache.ensure([1, 2, 3]);
		await settle();
		expect(requests).toHaveLength(1);
	});

	it('coalesces every ensure call in one tick into one request', async () => {
		const { requests, cache } = setup();
		cache.ensure([2]);
		cache.ensure([4]);
		cache.ensure([6, 2]);
		await settle();

		expect(requests).toEqual([[2, 4, 6]]);
	});

	it('splits a large fill at the cap and drops no id', async () => {
		const { requests, cache } = setup(2);
		const ids = [1, 2, 3, 4, 5];
		cache.ensure(ids);
		await settle();

		expect(requests).toEqual([[1, 2], [3, 4], [5]]);
		expect(requests.flat().sort((a, b) => a - b)).toEqual(ids);
	});

	it('caches an empty result, so a row with no todos is not refetched', async () => {
		const { queryClient, requests, cache } = setup();
		cache.ensure([1]);
		await settle();
		expect(cache.read(1)).toEqual([]);
		expect(queryClient.getQueryData(entry(1))).toEqual([]);

		cache.ensure([1]);
		await settle();
		expect(requests).toEqual([[1]]);
	});

	it('reports the written rows to onChanged once per batch', async () => {
		const { onChanged, cache } = setup();
		cache.ensure([2, 4, 5]);
		await settle();

		expect(onChanged).toHaveBeenCalledTimes(1);
		expect([...onChanged.mock.calls[0][0]].sort((a: number, b: number) => a - b)).toEqual([2, 4, 5]);
	});

	it('reuses fresh entries and refetches expired entries only once', async () => {
		const { queryClient, cache, requests } = setup();
		queryClient.setQueryData(entry(2), [todo(2, 'fresh')]);
		queryClient.setQueryData(entry(4), [todo(4, 'expired')], {
			updatedAt: Date.now() - PLAN_TODOS_STALE_TIME_MS,
		});

		cache.ensure([2, 4]);
		await Promise.resolve();
		cache.ensure([2, 4]);
		await settle();

		expect(requests).toEqual([[4]]);
		expect(cache.read(2)).toEqual([todo(2, 'fresh')]);
		expect(cache.read(4)).toEqual([todo(4)]);
	});

	it('keeps displayed data past cache GC and releases rows that leave the Library', async () => {
		vi.useFakeTimers();
		const { queryClient, cache } = setup();
		try {
			cache.setDisplayedRows([2, 4]);
			await vi.advanceTimersByTimeAsync(0);
			cache.setDisplayedRows([2]);
			await vi.advanceTimersByTimeAsync(PLAN_TODOS_GC_TIME_MS);
			expect(cache.read(2)).toEqual([todo(2)]);
			expect(cache.read(4)).toBeUndefined();

			cache.dispose();
			await vi.advanceTimersByTimeAsync(PLAN_TODOS_GC_TIME_MS);
			expect(cache.read(2)).toBeUndefined();
		} finally {
			cache.dispose();
			queryClient.clear();
			vi.useRealTimers();
		}
	});

	it('fills nothing after dispose', async () => {
		const { requests, cache } = setup();
		cache.dispose();
		cache.ensure([2]);
		await settle();
		expect(requests).toEqual([]);
	});
});

describe('PlanTodoCache mutations', () => {
	it('a todo change refetches only its own row, once, and never the Library list', async () => {
		const { queryClient, requests, cache } = setup();
		const listKey = queryKeys.content.list({ sortBy: 'UPDATED_AT', sortOrder: 'DESC', first: 50, after: null });
		queryClient.setQueryData(listKey, { content: { items: [] } });
		for (const id of [2, 4, 6]) queryClient.setQueryData(entry(id), [todo(id)]);

		await invalidateMyTodosForContents(queryClient, [4]);
		await settle();

		expect(requests).toEqual([[4]]);
		expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(false);
		expect(queryClient.getQueryState(entry(2))?.isInvalidated).toBe(false);
		expect(queryClient.getQueryState(entry(6))?.isInvalidated).toBe(false);
		expect(cache.read(4)).toEqual([todo(4)]);
	});

	it('a bulk change (a reorder over several rows) is one request', async () => {
		const { requests, queryClient, cache } = setup();
		for (const id of [2, 4, 6]) queryClient.setQueryData(entry(id), [todo(id)]);

		await invalidateMyTodosForContents(queryClient, [2, 4, 6]);
		await settle();

		expect(requests).toEqual([[2, 4, 6]]);
		expect(cache.read(6)).toEqual([todo(6)]);
	});

	it('a result is not written when its row was invalidated while it was in flight', async () => {
		const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		let calls = 0;
		let resolveFirst: (value: Map<number, ListPlanTodo[]>) => void = () => {};
		const fetchTodos = vi.fn((ids: number[]) => {
			calls += 1;
			if (calls === 1) {
				return new Promise<Map<number, ListPlanTodo[]>>((resolve) => {
					resolveFirst = resolve;
				});
			}
			return Promise.resolve(new Map(ids.map((id) => [id, [todo(id, 'fresh')]])));
		});
		const cache = new PlanTodoCache({ queryClient, viewerId: VIEWER, fetchTodos, onChanged: () => {} });
		queryClient.setQueryData(entry(2), [todo(2, 'seeded')]);

		await invalidateMyTodosForContents(queryClient, [2]);
		await settle();
		expect(calls).toBe(1);

		// A second change while the first fetch is in flight: TanStack dedupes this invalidation, so only
		// the mutation notification queues the row again.
		await invalidateMyTodosForContents(queryClient, [2]);
		resolveFirst(new Map([[2, [todo(2, 'stale')]]]));
		await settle();

		expect(calls).toBe(2);
		expect(cache.read(2)?.[0]?.action.label).toBe('fresh');
	});

	it('rejects a pre-rename response even when the row did not have a cache entry', async () => {
		const { queryClient, fetchTodos, cache, onChanged } = setup();
		let resolveFirst!: (value: Map<number, ListPlanTodo[]>) => void;
		fetchTodos.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveFirst = resolve;
				}),
		);
		cache.setDisplayedRows([2]);
		await settle();
		expect(queryClient.getQueryState(entry(2))).toBeUndefined();

		await invalidateAllMyTodos(queryClient);
		await settle();
		expect(fetchTodos).toHaveBeenCalledTimes(1);

		resolveFirst(new Map([[2, [todo(2, 'stale')]]]));
		await settle();
		expect(fetchTodos).toHaveBeenCalledTimes(2);
		expect(cache.read(2)).toEqual([todo(2)]);
		expect(onChanged).toHaveBeenCalledTimes(1);
	});

	it('keeps the last data after a failed refresh and retries only on the next mutation', async () => {
		const { queryClient, fetchTodos, cache, onError } = setup();
		const error = new Error('offline');
		queryClient.setQueryData(entry(2), [todo(2, 'old')]);
		cache.setDisplayedRows([2]);
		fetchTodos.mockRejectedValueOnce(error);

		await invalidateMyTodosForContents(queryClient, [2]);
		await settle();
		expect(fetchTodos).toHaveBeenCalledTimes(1);
		expect(onError).toHaveBeenCalledExactlyOnceWith(error);
		expect(cache.read(2)).toEqual([todo(2, 'old')]);
		expect(queryClient.getQueryState(entry(2))?.isInvalidated).toBe(true);

		await invalidateMyTodosForContents(queryClient, [2]);
		await settle();
		expect(fetchTodos).toHaveBeenCalledTimes(2);
		expect(cache.read(2)).toEqual([todo(2)]);
	});

	it('invalidateAllMyTodos refreshes every loaded plan entry and no other key', async () => {
		const { queryClient, requests, cache } = setup();
		queryClient.setQueryData(entry(2), [todo(2)]);
		queryClient.setQueryData(entry(4), [todo(4)]);
		const listKey = queryKeys.content.list({ first: 50 });
		queryClient.setQueryData(listKey, { content: { items: [] } });

		await invalidateAllMyTodos(queryClient);
		await settle();

		expect(requests.flat().sort((a, b) => a - b)).toEqual([2, 4]);
		expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(false);
		expect(cache.read(2)).toEqual([todo(2)]);
	});
});

describe('plan entry keys', () => {
	it('matches only the given viewer, and only plan entry keys', () => {
		const prefix = queryKeys.myTodosByContent.all();
		expect(planEntryContentId([...prefix, VIEWER, 2], VIEWER)).toBe(2);
		expect(planEntryContentId([...prefix, 8, 2], VIEWER)).toBeNull();
		expect(planEntryContentId([...prefix, 8, 2])).toBe(2);
		expect(planEntryContentId(queryKeys.content.list({ first: 50 }))).toBeNull();
	});
});

describe('planSortOrFilterActive', () => {
	const noSort = { getColumnState: () => [{ colId: 'item', sort: null }], getFilterModel: () => ({}) };

	it('is false while no plan column is sorted or filtered', () => {
		expect(planSortOrFilterActive(noSort)).toBe(false);
	});

	it('is true when a plan column is sorted', () => {
		const api = { ...noSort, getColumnState: () => [{ colId: 'planDue', sort: 'asc' }] };
		expect(planSortOrFilterActive(api)).toBe(true);
	});

	it('is true when a plan column is filtered', () => {
		const api = { ...noSort, getFilterModel: () => ({ planStatus: { filterType: 'text' } }) };
		expect(planSortOrFilterActive(api)).toBe(true);
	});
});

describe('the reader the cells and export use', () => {
	it('reads undefined until a reader is set, then delegates to it', () => {
		expect(readPlanTodos(2)).toBeUndefined();
		setPlanTodoReader((id) => (id === 2 ? [todo(2)] : undefined));
		expect(readPlanTodos(2)).toEqual([todo(2)]);
		setPlanTodoReader(null);
		expect(readPlanTodos(2)).toBeUndefined();
	});
});
