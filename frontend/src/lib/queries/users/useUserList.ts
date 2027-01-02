import { createQuery } from '@tanstack/svelte-query';
import { graphqlRequest } from '../client';
import { queryKeys } from '../keys';
import { LIST_USERS, type UsersResponse } from './index';

/**
 * The users list (LIST_USERS), one cached request for the session. Shared by the username lookup
 * (`useUsernames`) and the new-thread picker, so both read one entry under `queryKeys.users.list`.
 */
export function useUserList() {
	return createQuery(() => ({
		queryKey: queryKeys.users.list(),
		queryFn: () => graphqlRequest<UsersResponse>(LIST_USERS),
		staleTime: 5 * 60 * 1000,
	}));
}
