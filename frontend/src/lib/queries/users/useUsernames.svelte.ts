import { useUserList } from './useUserList';

/**
 * Reactive `userId → username` lookup, backed by the shared users-list cache.
 *
 * The Activity grid shows who added each row without asking the content query
 * to resolve `addedBy` per page (which costs an extra SQL statement per load);
 * the users list is one cached request for the whole session instead.
 */
export function useUsernames() {
	const usersQuery = useUserList();

	const byId = $derived(new Map((usersQuery.data?.users ?? []).map((u) => [u.id, u.username])));

	return {
		get byId(): ReadonlyMap<string, string> {
			return byId;
		},
	};
}
