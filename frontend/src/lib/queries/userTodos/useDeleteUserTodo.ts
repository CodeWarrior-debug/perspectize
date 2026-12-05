import { createMutation, useQueryClient } from '@tanstack/svelte-query';
import { graphqlRequest } from '../client';
import { DELETE_USER_TODO, type DeleteUserTodoResponse } from './index';
import { queryKeys } from '../keys';
import { invalidateMyTodosForContents } from './myTodosByContent';

/**
 * `mutate({ id, contentId })`: `contentId` is the content row the todo sat on (null for a free-text
 * todo), so only that row's plan entry is refetched. A `false` answer from the server is an error.
 */
export function useDeleteUserTodo() {
	const queryClient = useQueryClient();

	return createMutation(() => ({
		mutationFn: async ({ id, contentId }: { id: string; contentId: number | null }) => {
			const data = await graphqlRequest<DeleteUserTodoResponse>(DELETE_USER_TODO, { id });
			if (!data?.deleteUserTodo) throw new Error('Delete was not confirmed by the server');
			return { id, contentId };
		},
		onSuccess: ({ id, contentId }) => {
			// The row is gone: drop its detail rather than refetching a deleted id.
			queryClient.removeQueries({ queryKey: queryKeys.userTodos.detail(id), exact: true });
			queryClient.invalidateQueries({ queryKey: queryKeys.userTodos.lists() });
			void invalidateMyTodosForContents(queryClient, contentId === null ? [] : [contentId]);
		},
	}));
}
