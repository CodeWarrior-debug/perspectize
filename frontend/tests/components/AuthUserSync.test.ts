import { describe, it, expect, vi, beforeEach } from 'vitest';
import { flushSync } from 'svelte';
import { render } from '@testing-library/svelte';
import { reactiveClerk } from './authUserSyncClerk.svelte';
import AuthUserSync from '#lib/components/AuthUserSync.svelte';

const {
	mockSetSelectedUserId,
	mockClearUserSelection,
	mockEvictUserScopedQueries,
	mockQueryClient,
	mockClerkContext,
	mockQueryState,
} = vi.hoisted(() => ({
	mockSetSelectedUserId: vi.fn(),
	mockClearUserSelection: vi.fn(),
	mockEvictUserScopedQueries: vi.fn(),
	mockQueryClient: { name: 'queryClient' },
	mockClerkContext: {
		isLoaded: true,
		auth: { userId: null as string | null },
	},
	mockQueryState: {
		isLoading: false,
		error: null as Error | null,
		data: null as { me: { id: string; username: string } } | null,
	},
}));

let capturedQueryOptions: any;

// The me query is built by useMe(); this mock observes its options.
vi.mock('@tanstack/svelte-query', () => ({
	createQuery: vi.fn((optionsFn: () => any) => {
		capturedQueryOptions = optionsFn();
		return mockQueryState;
	}),
}));

// Tests that change auth mid-life need a $state-backed context, like the real
// ClerkProvider; the plain object covers everything else.
let useReactive = false;

vi.mock('svelte-clerk', () => ({
	useClerkContext: vi.fn(() => (useReactive ? reactiveClerk : mockClerkContext)),
}));

vi.mock('#lib/queries/client.js', () => ({
	graphqlRequest: vi.fn(),
	queryClient: mockQueryClient,
}));

vi.mock('#lib/queries/account/index.js', () => ({
	evictAllExceptViewerIndependentQueries: (...args: unknown[]) => mockEvictUserScopedQueries(...args),
}));

vi.mock('#lib/queries/users/index.js', () => ({
	ME: 'mock-me-query',
}));

vi.mock('#lib/stores/userSelection.svelte.js', () => ({
	setSelectedUserId: (...args: unknown[]) => mockSetSelectedUserId(...args),
	clearUserSelection: () => mockClearUserSelection(),
}));

describe('AuthUserSync', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		capturedQueryOptions = undefined;
		useReactive = false;
		reactiveClerk.isLoaded = true;
		reactiveClerk.auth.userId = null;
		mockClerkContext.isLoaded = true;
		mockClerkContext.auth.userId = null;
		mockQueryState.isLoading = false;
		mockQueryState.error = null;
		mockQueryState.data = null;
	});

	it('does not sync while Clerk is still loading', () => {
		mockClerkContext.isLoaded = false;
		mockClerkContext.auth.userId = null;
		render(AuthUserSync);
		expect(mockEvictUserScopedQueries).not.toHaveBeenCalled();
		expect(mockSetSelectedUserId).not.toHaveBeenCalled();
		expect(mockClearUserSelection).not.toHaveBeenCalled();
	});

	it('on initial sign-in, syncs selected user without clearing the cache (siblings may already be fetching)', () => {
		mockClerkContext.isLoaded = true;
		mockClerkContext.auth.userId = 'clerk_user_123';
		mockQueryState.data = { me: { id: '5', username: 'alice' } };
		render(AuthUserSync);
		expect(mockEvictUserScopedQueries).not.toHaveBeenCalled();
		expect(mockSetSelectedUserId).toHaveBeenCalledWith(5);
		expect(mockClearUserSelection).not.toHaveBeenCalled();
	});

	it('on initial signed-out load, does not clear the cache but clears user selection', () => {
		mockClerkContext.isLoaded = true;
		mockClerkContext.auth.userId = null;
		render(AuthUserSync);
		expect(mockEvictUserScopedQueries).not.toHaveBeenCalled();
		expect(mockClearUserSelection).toHaveBeenCalledTimes(1);
		expect(mockSetSelectedUserId).not.toHaveBeenCalled();
	});

	it('on a later sign-out, clears query cache and clears user selection', () => {
		reactiveClerk.auth.userId = 'clerk_user_A';
		useReactive = true;
		render(AuthUserSync);
		expect(mockEvictUserScopedQueries).not.toHaveBeenCalled();

		reactiveClerk.auth.userId = null;
		flushSync();
		expect(mockEvictUserScopedQueries).toHaveBeenCalledTimes(1);
		expect(mockEvictUserScopedQueries).toHaveBeenCalledWith(mockQueryClient);
		expect(mockClearUserSelection).toHaveBeenCalledTimes(1);
	});

	it('account switch in place: clears the cache and re-syncs for the new user', () => {
		reactiveClerk.auth.userId = 'clerk_user_A';
		useReactive = true;
		mockQueryState.data = { me: { id: '1', username: 'alice' } };
		render(AuthUserSync);
		expect(mockSetSelectedUserId).toHaveBeenCalledWith(1);
		expect(mockEvictUserScopedQueries).not.toHaveBeenCalled();

		mockQueryState.data = { me: { id: '2', username: 'bob' } };
		reactiveClerk.auth.userId = 'clerk_user_B';
		flushSync();
		expect(mockEvictUserScopedQueries).toHaveBeenCalledTimes(1);
		expect(mockSetSelectedUserId).toHaveBeenCalledWith(2);
	});

	it('constructs the me query with a clerk-scoped key, 5 minute staleTime, and enabled when signed in', () => {
		mockClerkContext.isLoaded = true;
		mockClerkContext.auth.userId = 'clerk_user_123';
		render(AuthUserSync);
		expect(capturedQueryOptions.queryKey).toEqual(['me', 'clerk_user_123']);
		expect(capturedQueryOptions.staleTime).toBe(5 * 60 * 1000);
		expect(capturedQueryOptions.enabled).toBe(true);
	});

	it('disables the me query while signed out', () => {
		mockClerkContext.isLoaded = true;
		mockClerkContext.auth.userId = null;
		render(AuthUserSync);
		expect(capturedQueryOptions.enabled).toBe(false);
	});
});
