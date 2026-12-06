import { useQueryClient } from '@tanstack/svelte-query';
import { graphqlRequest } from '../client';
import { queryKeys } from '../keys';
import {
	USER_TODOS_LOOKUP,
	USER_TODO_STALE_TIME_MS,
	type UserTodoItem,
	type UserTodosArgs,
	type UserTodosResponse,
} from './index';

/**
 * On-demand lookup of one page of todos in the full todo shape, for a one-off check after a user
 * action (perspective save; no standing subscription, so no request on mount). It has its own
 * query and key (`userTodos.lookup`), apart from the Plan list, whose rows carry only the chosen
 * columns' fields; the key sits under `userTodos.lists()`, so todo mutations evict it too.
 */
export function useFetchUserTodos() {
	const queryClient = useQueryClient();

	return async (args: UserTodosArgs): Promise<UserTodoItem[]> => {
		const data = await queryClient.fetchQuery({
			queryKey: queryKeys.userTodos.lookup(args),
			queryFn: () => graphqlRequest<UserTodosResponse>(USER_TODOS_LOOKUP, args),
			staleTime: USER_TODO_STALE_TIME_MS,
		});
		return data.userTodos.items;
	};
}
