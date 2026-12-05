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

// Listen to mutations directly: TanStack emits no invalidation event for an absent
// entry or one that is already invalidated after an earlier refresh failed.
type PlanInvalidationListener = (contentIds: ReadonlySet<number> | null) => void;
const invalidations = new WeakMap<QueryClient, Set<PlanInvalidationListener>>();

export function subscribeToPlanInvalidations(queryClient: QueryClient, listener: PlanInvalidationListener): () => void {
	const listeners = invalidations.get(queryClient) ?? new Set<PlanInvalidationListener>();
	invalidations.set(queryClient, listeners);
	listeners.add(listener);
	return () => listeners.delete(listener);
}

function invalidatePlanEntries(queryClient: QueryClient, contentIds: ReadonlySet<number> | null): Promise<void> {
	const result = queryClient.invalidateQueries({
		predicate: (query) => {
			const id = planEntryContentId(query.queryKey);
			return id !== null && (contentIds === null || contentIds.has(id));
		},
		refetchType: 'none',
	});
	for (const listener of invalidations.get(queryClient) ?? []) listener(contentIds);
	return result;
}

/**
 * Marks the plan entries of these content rows stale. The cache refetches exactly those rows (one
 * batched call) while the list is mounted, and the next mount refetches them otherwise. `refetchType:
 * 'none'` keeps the invalidation from refetching by itself, since the cache owns the refetch.
 */
export function invalidateMyTodosForContents(queryClient: QueryClient, contentIds: readonly number[]): Promise<void> {
	return contentIds.length === 0 ? Promise.resolve() : invalidatePlanEntries(queryClient, new Set(contentIds));
}

/** Marks all plan rows stale: for changes that alter many rows at once (a list rename or delete). */
export function invalidateAllMyTodos(queryClient: QueryClient): Promise<void> {
	return invalidatePlanEntries(queryClient, null);
}

/** The content ids of todos that sit on a content row. A free-text todo (no content) has none. */
export function contentIdsOfTodos(todos: readonly { content: { id: string } | null }[]): number[] {
	return todos.flatMap((todo) => (todo.content ? [Number(todo.content.id)] : []));
}
