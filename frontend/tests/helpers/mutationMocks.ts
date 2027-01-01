// Fakes for unit-testing a mutation hook without a QueryClient provider. Wire them
// up in the test file, since `vi.mock` is hoisted per file:
//
//   vi.mock('@tanstack/svelte-query', async () => (await import('../helpers/mutationMocks')).svelteQueryMock);
//
// These fakes only record calls. To assert that a key evicts anything, use a real
// QueryClient (`queryBudget.ts`).
import { vi } from 'vitest';

export const mockMutate = vi.fn();
export const mockInvalidateQueries = vi.fn();
export const mockSetQueriesData = vi.fn();
export const mockGetQueriesData = vi.fn(() => [] as unknown[]);
export const mockCancelQueries = vi.fn(() => Promise.resolve());
export const mockSetQueryData = vi.fn();
export const mockToastSuccess = vi.fn();
export const mockToastError = vi.fn();
export const mockToastWarning = vi.fn();
export const mockGraphqlRequest = vi.fn();

/** The options the hook under test passed to `createMutation`. */
export let capturedMutationOptions: any;

export const svelteQueryMock = {
	createMutation: vi.fn((optionsFn: () => unknown) => {
		capturedMutationOptions = optionsFn();
		return { mutate: mockMutate, isPending: false };
	}),
	useQueryClient: vi.fn(() => ({
		invalidateQueries: mockInvalidateQueries,
		setQueriesData: mockSetQueriesData,
		getQueriesData: mockGetQueriesData,
		cancelQueries: mockCancelQueries,
		setQueryData: mockSetQueryData,
	})),
};

export const sonnerMock = {
	toast: { success: mockToastSuccess, error: mockToastError, warning: mockToastWarning },
};

export const clientMock = { graphqlRequest: mockGraphqlRequest };

/** Clears every mock, then calls the hook so its options are captured. */
export async function mountHook(load: () => Promise<() => unknown>) {
	vi.clearAllMocks();
	capturedMutationOptions = undefined;
	(await load())();
}
