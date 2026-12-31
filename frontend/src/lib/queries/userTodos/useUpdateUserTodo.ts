import { createMutation, useQueryClient } from '@tanstack/svelte-query';
import { graphqlRequest } from '../client';
import {
	UPDATE_USER_TODO,
	type UpdateUserTodoInput,
	type UpdateUserTodoResponse,
	type UserTodoByIDResponse,
	type UserTodosResponse,
} from './index';
import { queryKeys } from '../keys';

export function useUpdateUserTodo() {
	const queryClient = useQueryClient();

	return createMutation(() => ({
		mutationFn: async (input: UpdateUserTodoInput) => {
			const data = await graphqlRequest<UpdateUserTodoResponse>(UPDATE_USER_TODO, { input });
			return data.updateUserTodo;
		},
		onSuccess: async (todo) => {
			const detailKey = queryKeys.userTodos.detail(todo.id);
			await queryClient.cancelQueries({ queryKey: detailKey, exact: true });
			// The result is the full todo, so it is this todo's detail as is: reopening the edit
			// dialog reads it with no request.
			queryClient.setQueryData<UserTodoByIDResponse>(detailKey, { userTodoByID: todo });
			// A list row holds only its columns' fields: the result is spread over it, never put in
			// its place, so the row keeps every field it had.
			queryClient.setQueriesData<UserTodosResponse>({ queryKey: queryKeys.userTodos.lists() }, (old) =>
				old?.userTodos?.items
					? {
							...old,
							userTodos: {
								...old.userTodos,
								items: old.userTodos.items.map((row) => (row.id === todo.id ? { ...row, ...todo } : row)),
							},
						}
					: old,
			);
			// The lists it may now sort or filter differently in.
			queryClient.invalidateQueries({ queryKey: queryKeys.userTodos.lists() });
		},
	}));
}
