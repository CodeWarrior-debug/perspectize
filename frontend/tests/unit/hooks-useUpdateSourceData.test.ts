import { describe, it, expect, vi, beforeEach } from 'vitest';
import { preloadLazy } from '../helpers/warmUp';

const { mockMutate, mockInvalidateQueries, mockSetQueriesData, mockToastSuccess, mockToastError } = vi.hoisted(() => ({
	mockMutate: vi.fn(),
	mockInvalidateQueries: vi.fn(),
	mockSetQueriesData: vi.fn(),
	mockToastSuccess: vi.fn(),
	mockToastError: vi.fn(),
}));

let capturedMutationOptions: any;

vi.mock('@tanstack/svelte-query', () => ({
	createMutation: vi.fn((optionsFn: () => any) => {
		capturedMutationOptions = optionsFn();
		return {
			mutate: mockMutate,
			isPending: false,
		};
	}),
	useQueryClient: vi.fn(() => ({
		invalidateQueries: mockInvalidateQueries,
		setQueriesData: mockSetQueriesData,
		setQueryData: vi.fn(),
		getQueryState: vi.fn(),
		cancelQueries: vi.fn(),
	})),
}));

vi.mock('svelte-sonner', () => ({
	toast: {
		success: mockToastSuccess,
		error: mockToastError,
	},
}));

const mockGraphqlRequest = vi.fn();
vi.mock('#lib/queries/client.js', () => ({
	graphqlRequest: mockGraphqlRequest,
}));

// The tests import these inside their bodies; load them once up front so the first
// test doesn't pay the module transform, which balloons under full-suite load (#728).
preloadLazy(
	() => import('#lib/queries/content/index.js'),
	() => import('#lib/queries/content/useUpdateSourceData.js'),
);

describe('useUpdateSourceData hook', () => {
	beforeEach(async () => {
		vi.clearAllMocks();
		capturedMutationOptions = undefined;
		const { useUpdateSourceData } = await import('#lib/queries/content/useUpdateSourceData.js');
		useUpdateSourceData();
	});

	describe('mutationFn', () => {
		it('calls graphqlRequest with the contentId coerced to a number', async () => {
			mockGraphqlRequest.mockResolvedValue({ updateContentSourceData: { id: '42', name: 'Video' } });

			await capturedMutationOptions.mutationFn('42');

			expect(mockGraphqlRequest).toHaveBeenCalledWith(expect.anything(), { contentId: 42 });
		});
	});

	describe('onSuccess cache update callback', () => {
		it('patches only the matching item in cached list data, keeping fields the mutation does not select', async () => {
			const updated = { id: '1', name: 'Refreshed Title' };
			mockSetQueriesData.mockImplementation((_filter: any, updater: Function) => {
				const oldData = {
					content: {
						items: [
							{ id: '1', name: 'Old Title', primaryCategory: { label: 'Film' } },
							{ id: '2', name: 'Untouched' },
						],
						totalCount: 2,
					},
				};
				const result = updater(oldData);
				expect(result.content.items[0]).toEqual({ ...updated, primaryCategory: { label: 'Film' } });
				expect(result.content.items[1]).toEqual({ id: '2', name: 'Untouched' });
			});

			await capturedMutationOptions.onSuccess({ updateContentSourceData: updated });
			expect(mockSetQueriesData).toHaveBeenCalled();
			expect(mockInvalidateQueries).toHaveBeenCalled();
		});

		it('returns undefined when cache has no existing data', async () => {
			mockSetQueriesData.mockImplementation((_filter: any, updater: Function) => {
				const result = updater(undefined);
				expect(result).toBeUndefined();
			});

			await capturedMutationOptions.onSuccess({ updateContentSourceData: { id: '1', name: 'Video' } });
		});

		it('shows a success toast with the video name', async () => {
			mockSetQueriesData.mockImplementation(() => {});
			await capturedMutationOptions.onSuccess({ updateContentSourceData: { id: '1', name: 'Refreshed Title' } });
			expect(mockToastSuccess).toHaveBeenCalledWith('Updated: Refreshed Title');
		});

		it('does nothing when the response has no updated item', async () => {
			await capturedMutationOptions.onSuccess({ updateContentSourceData: null });
			expect(mockSetQueriesData).not.toHaveBeenCalled();
			expect(mockToastSuccess).not.toHaveBeenCalled();
		});
	});

	describe('onError branches', () => {
		it('shows "not found" message for content-not-found errors', () => {
			capturedMutationOptions.onError(new Error('content not found'));
			expect(mockToastError).toHaveBeenCalledWith('This item could not be found');
		});

		it('shows server unreachable message for "load failed" errors', () => {
			capturedMutationOptions.onError(new Error('load failed'));
			expect(mockToastError).toHaveBeenCalledWith('Cannot reach the server. Check your connection and try again.');
		});

		it('shows sign-in message for authentication errors', () => {
			capturedMutationOptions.onError(new Error('access denied: authentication required'));
			expect(mockToastError).toHaveBeenCalledWith('Please sign in to update source data');
		});

		it('shows generic fallback message for unrecognized errors', () => {
			capturedMutationOptions.onError(new Error('something unexpected'));
			expect(mockToastError).toHaveBeenCalledWith('Failed to update source data. Please try again.');
		});
	});
});

describe('UPDATE_CONTENT_SOURCE_DATA selection set', () => {
	// The hook swaps the mutation result into cached list rows. List rows carry `book`/`movie`,
	// so a result without them blanks the Book/Movie tiles (including the Open Library
	// reading-log counts) until the next reload.
	it('selects the typed payloads list rows carry, so a refreshed row keeps them', async () => {
		const { UPDATE_CONTENT_SOURCE_DATA } = await import('#lib/queries/content/index.js');
		const { libraryFragmentsByName } = await import('#lib/utils/libraryColumns/index.js');
		const listRowFields = [...libraryFragmentsByName().values()].flatMap((f) => f.fields);
		for (const field of ['book', 'movie']) {
			expect(listRowFields).toContain(field);
			expect(UPDATE_CONTENT_SOURCE_DATA).toMatch(new RegExp(`\\n\\s+${field}\\n`));
		}
	});
});
