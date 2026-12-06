import { createQuery, hashKey, useQueryClient } from '@tanstack/svelte-query';
import { graphqlRequest } from '../client';
import { largerCachedEntry, type BuiltTableQuery } from '../fieldSelection/index.js';
import { USER_TODO_STALE_TIME_MS, type UserTodosArgs, type UserTodosResponse } from './index';
import { planListQuery } from './planListQuery';
import { queryKeys } from '../keys';
import { loadPlanLayout } from '#lib/utils/planColumnLayouts.js';

/**
 * The query options for one page of todos with the field set `built` (planListQuery). The queryKey
 * holds the same `variables` object that is sent plus `fields: built.fieldSetKey`, so every filter,
 * sort and page argument, and every change of columns, changes the cache entry. `fields` is never
 * sent.
 */
export function userTodosOptions(variables: UserTodosArgs, built: BuiltTableQuery) {
	return {
		queryKey: queryKeys.userTodos.list({ ...variables, fields: built.fieldSetKey }),
		queryFn: () => graphqlRequest<UserTodosResponse>(built.query, variables),
		staleTime: USER_TODO_STALE_TIME_MS,
	};
}

/**
 * Placeholder data for a change of sort, page or columns only: while the new key fetches, the
 * previous page stays on screen, so the Plan grid is not unmounted (which would drop its header sort
 * and arrow). A change of filter (All → a list, Unlisted, …) gets no placeholder: its rows must not
 * show under another selection, and a list grid's drag-reorder ids come from the rows it shows.
 * Only `filter` is compared, so the key's `fields` never decides it.
 */
export function sortOnlyPlaceholder(variables: UserTodosArgs) {
	return (previousData: UserTodosResponse | undefined, previousQuery: { queryKey: readonly unknown[] } | undefined) => {
		const previousVariables = previousQuery?.queryKey.at(-1) as UserTodosArgs | undefined;
		if (!previousData || !previousVariables) return undefined;
		const sameFilter = hashKey([previousVariables.filter ?? null]) === hashKey([variables.filter ?? null]);
		return sameFilter ? previousData : undefined;
	};
}

/**
 * One page of the caller's visible todos, selecting the fields of the saved Plan column layout (or
 * every column). `layoutVersion` must change whenever that layout is saved or cleared, so the list
 * re-reads it.
 *
 * A key with no data yet starts from a cached entry of the same list with a larger field set, when
 * there is one (columns removed): its rows already carry every field this query selects, so no
 * fetch runs until that data goes stale.
 */
export function useUserTodos(args: () => UserTodosArgs, layoutVersion: () => number) {
	const client = useQueryClient();
	return createQuery(() => {
		layoutVersion();
		const variables = args();
		const options = userTodosOptions(variables, planListQuery(loadPlanLayout()));
		return {
			...options,
			initialData: () => largerCachedEntry<UserTodosResponse>(client, options.queryKey)?.data,
			initialDataUpdatedAt: () => largerCachedEntry<UserTodosResponse>(client, options.queryKey)?.updatedAt,
			placeholderData: sortOnlyPlaceholder(variables),
		};
	});
}
