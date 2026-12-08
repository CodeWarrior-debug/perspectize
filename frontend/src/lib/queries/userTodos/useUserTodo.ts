import { createQuery, useQueryClient } from '@tanstack/svelte-query';
import { browser } from '$app/env';
import { graphqlRequest } from '../client';
import { USER_TODO_BY_ID, USER_TODO_STALE_TIME_MS, type UserTodoByIDResponse } from './index';
import { queryKeys } from '../keys';

/** Key, request and freshness of one full todo; shared by the query and the hover prefetch. */
export function userTodoOptions(id: string) {
	return {
		queryKey: queryKeys.userTodos.detail(id),
		queryFn: () => graphqlRequest<UserTodoByIDResponse>(USER_TODO_BY_ID, { id }),
		staleTime: USER_TODO_STALE_TIME_MS,
	};
}

/**
 * One full todo (every field the edit form reads and sends back). A Plan list row holds only the
 * fields its columns select, so the edit dialog opens from this, never from the row: a form built
 * from a row without `comments` or dates would save those fields as null.
 */
export function useUserTodo(id: () => string | null) {
	return createQuery(() => ({
		...userTodoOptions(id() ?? ''),
		enabled: browser && id() !== null,
	}));
}

/**
 * Starts fetching a todo ahead of its edit dialog (row hover). Inside the staleTime a repeat
 * prefetch makes no request, and the dialog then reads the cached todo.
 */
export function usePrefetchUserTodo(): (id: string) => void {
	const queryClient = useQueryClient();
	return (id) => void queryClient.prefetchQuery(userTodoOptions(id));
}
