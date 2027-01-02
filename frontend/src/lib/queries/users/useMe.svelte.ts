import { createQuery } from '@tanstack/svelte-query';
import { useAuthState } from '#lib/auth/useAuthState.js';
import { graphqlRequest } from '#lib/queries/client.js';
import { ME, type MeResponse, type Me } from '#lib/queries/users/index.js';
import { queryKeys } from '#lib/queries/keys.js';

/**
 * Reactive access to the signed-in user and whether they are an admin.
 *
 * Every consumer (and the account sync in `AuthUserSync.svelte`) reads this one
 * query, so they share the TanStack cache entry under `queryKeys.me.current`
 * and never trigger a second network request.
 */
export function useMe() {
	const auth = useAuthState();
	const clerkUserId = $derived(auth.userId);

	const meQuery = createQuery(() => ({
		queryKey: queryKeys.me.current(clerkUserId),
		queryFn: () => graphqlRequest<MeResponse>(ME),
		enabled: auth.isLoaded && !!clerkUserId,
		staleTime: 5 * 60 * 1000,
	}));

	return {
		get me(): Me | null {
			return meQuery.data?.me ?? null;
		},
		get isAdmin(): boolean {
			return meQuery.data?.me?.role === 'ADMIN';
		},
		/** Testers and above see features that aren't released to everyone. Hides UI only; the backend enforces it. */
		get canPreview(): boolean {
			const role = meQuery.data?.me?.role;
			return role === 'TESTER' || role === 'ADMIN';
		},
		/** True once the ME query finished successfully (data or explicit null me). */
		get isSettled(): boolean {
			return meQuery.isSuccess || meQuery.isError;
		},
		get isSuccess(): boolean {
			return meQuery.isSuccess;
		},
		get isError(): boolean {
			return meQuery.isError;
		},
	};
}
