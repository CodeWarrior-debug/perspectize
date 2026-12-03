/**
 * The viewer's plan todos per Activity row. Each row is one cache entry, keyed by (viewer, content id)
 * and filled by one batched `myTodosByContent` call (planTodoCache.ts). Mutations reach these entries
 * only through the helpers below, which invalidate by content id and never touch the Library list.
 */
import { gql } from 'graphql-request';
import type { QueryClient } from '@tanstack/svelte-query';
import { queryKeys } from '../keys';

/** One of the viewer's open or finished plan todos on a row, as the Plan columns read it. */
export interface ListPlanTodo {
	id: string;
	action: { label: string };
	priority: number | null;
	status: 'NOT_STARTED' | 'IN_PROGRESS' | 'DONE' | 'DROPPED';
	percentComplete: number;
	/** ISO date, YYYY-MM-DD. */
	dueDate: string | null;
	list: { id: string; name: string } | null;
	listPosition: number | null;
}

export const MY_TODOS_BY_CONTENT = gql`
	query MyTodosByContent($contentIds: [IntID!]!) {
		myTodosByContent(contentIds: $contentIds) {
			id
			content {
				id
			}
			action {
				label
			}
			priority
			status
			percentComplete
			dueDate
			list {
				id
				name
			}
			listPosition
		}
	}
`;

export interface MyTodosByContentResponse {
	myTodosByContent: (ListPlanTodo & { content: { id: string } | null })[];
}

/**
 * The backend's cap on one myTodosByContent call (MaxMyTodosContentIDs). A larger request is
 * rejected there, so the cache splits its requests at this size and never drops an id.
 */
export const MY_TODOS_BY_CONTENT_MAX_IDS = 200;

/**
 * The content id of a plan entry key, or null for any other key. With `viewerId`, only that viewer's
 * entries match.
 */
export function planEntryContentId(queryKey: readonly unknown[], viewerId?: number): number | null {
	const prefix = queryKeys.myTodosByContent.all();
	if (queryKey.length !== prefix.length + 2) return null;
	for (let i = 0; i < prefix.length; i++) {
		if (queryKey[i] !== prefix[i]) return null;
	}
	const viewer = queryKey[prefix.length];
	const contentId = queryKey[prefix.length + 1];
	if (viewerId !== undefined && viewer !== viewerId) return null;
	return typeof contentId === 'number' ? contentId : null;
}

/*
 * A change counter per row, kept per QueryClient. TanStack emits no event for an invalidation of a query
 * that is already invalidated, so a fetch that is in flight cannot see a second change through the cache;
 * the counter lets it notice, and planTodoCache re-fetches that row.
 */
const generations = new WeakMap<QueryClient, Map<number, number>>();

/** The change counter of a row. It only ever grows, so a fetch can compare it before and after. */
export function planGenerationOf(queryClient: QueryClient, contentId: number): number {
	return generations.get(queryClient)?.get(contentId) ?? 0;
}

function bumpGenerations(queryClient: QueryClient, contentIds: readonly number[]): void {
	let counts = generations.get(queryClient);
	if (!counts) {
		counts = new Map();
		generations.set(queryClient, counts);
	}
	for (const id of contentIds) counts.set(id, (counts.get(id) ?? 0) + 1);
}

/**
 * Marks the plan entries of these content rows stale. The cache refetches exactly those rows (one
 * batched call) while the list is mounted, and the next mount refetches them otherwise. `refetchType:
 * 'none'` keeps the invalidation from refetching by itself, since the cache owns the refetch.
 */
export function invalidateMyTodosForContents(queryClient: QueryClient, contentIds: readonly number[]): Promise<void> {
	const ids = [...new Set(contentIds)];
	if (ids.length === 0) return Promise.resolve();
	bumpGenerations(queryClient, ids);
	const wanted = new Set(ids);
	return queryClient.invalidateQueries({
		predicate: (query) => {
			const id = planEntryContentId(query.queryKey);
			return id !== null && wanted.has(id);
		},
		refetchType: 'none',
	});
}

/** Marks every loaded plan entry stale: for changes that alter many rows at once (a list rename or delete). */
export function invalidateAllMyTodos(queryClient: QueryClient): Promise<void> {
	const loaded = queryClient
		.getQueryCache()
		.findAll({ predicate: (query) => planEntryContentId(query.queryKey) !== null })
		.map((query) => planEntryContentId(query.queryKey))
		.filter((id): id is number => id !== null);
	bumpGenerations(queryClient, loaded);
	return queryClient.invalidateQueries({
		predicate: (query) => planEntryContentId(query.queryKey) !== null,
		refetchType: 'none',
	});
}

/** The content ids of todos that sit on a content row. A free-text todo (no content) has none. */
export function contentIdsOfTodos(todos: readonly { content: { id: string } | null }[]): number[] {
	return todos.flatMap((todo) => (todo.content ? [Number(todo.content.id)] : []));
}
