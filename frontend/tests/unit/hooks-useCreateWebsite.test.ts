import { describe, it, expect, vi, beforeEach } from 'vitest';
import { preloadLazy } from '../helpers/warmUp';

const { mockInvalidateQueries, mockToastSuccess, mockToastError, mockGraphqlRequest } = vi.hoisted(() => ({
	mockInvalidateQueries: vi.fn(),
	mockToastSuccess: vi.fn(),
	mockToastError: vi.fn(),
	mockGraphqlRequest: vi.fn(),
}));

let capturedMutationOptions: any;

vi.mock('@tanstack/svelte-query', () => ({
	createMutation: vi.fn((optionsFn: () => any) => {
		capturedMutationOptions = optionsFn();
		return { mutate: vi.fn(), isPending: false };
	}),
	useQueryClient: vi.fn(() => ({ invalidateQueries: mockInvalidateQueries })),
}));

vi.mock('svelte-sonner', () => ({
	toast: { success: mockToastSuccess, error: mockToastError },
}));

vi.mock('#lib/queries/client.js', () => ({ graphqlRequest: mockGraphqlRequest }));

preloadLazy(
	() => import('$app/navigation'),
	() => import('#lib/queries/content/index.js'),
	() => import('#lib/queries/content/useCreateWebsite.js'),
	() => import('#lib/queries/keys.js'),
);

describe('useCreateWebsite hook', () => {
	beforeEach(async () => {
		vi.clearAllMocks();
		capturedMutationOptions = undefined;
		const { useCreateWebsite } = await import('#lib/queries/content/useCreateWebsite.js');
		useCreateWebsite();
	});

	it('sends the url through createContent with the website variant', async () => {
		mockGraphqlRequest.mockResolvedValue({});
		const { CREATE_CONTENT_FROM_WEBSITE } = await import('#lib/queries/content/index.js');
		await capturedMutationOptions.mutationFn('https://example.org/');
		expect(mockGraphqlRequest).toHaveBeenCalledWith(CREATE_CONTENT_FROM_WEBSITE, {
			input: { website: { url: 'https://example.org/' } },
		});
	});

	it('toasts the added title with a "Go to website" action that opens it on Activity', async () => {
		const { goto } = await import('$app/navigation');
		capturedMutationOptions.onSuccess({
			createContent: {
				content: { id: '42', name: 'Example', url: 'https://example.org/', contentType: 'WEBSITE' },
				alreadyExisted: false,
			},
		});
		expect(mockToastSuccess).toHaveBeenCalledWith('Added: Example', {
			action: { label: 'Go to website', onClick: expect.any(Function) },
		});
		mockToastSuccess.mock.calls[0][1].action.onClick();
		expect(goto).toHaveBeenCalledWith('/content-library?open=42');
	});

	it('says "Already saved" when the server returns an existing row', () => {
		capturedMutationOptions.onSuccess({
			createContent: {
				content: { id: '7', name: 'Example', url: 'https://example.org/', contentType: 'WEBSITE' },
				alreadyExisted: true,
			},
		});
		expect(mockToastSuccess).toHaveBeenCalledWith('Already saved: Example', expect.any(Object));
	});

	it('refetches content and metrics lists on success', async () => {
		const { queryKeys } = await import('#lib/queries/keys.js');
		capturedMutationOptions.onSuccess({
			createContent: { content: { id: '1', name: 'Example' }, alreadyExisted: false },
		});
		expect(mockInvalidateQueries).toHaveBeenCalledTimes(2);
		expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: queryKeys.content.lists() });
		expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: queryKeys.metrics.lists() });
	});

	it('network errors say the server could not be reached', () => {
		capturedMutationOptions.onError(new Error('Failed to fetch'));
		expect(mockToastError).toHaveBeenCalledWith('Cannot reach the server. Check your connection and try again.');
	});

	it('auth errors prompt the user to sign in', () => {
		capturedMutationOptions.onError(new Error('access denied: authentication required'));
		expect(mockToastError).toHaveBeenCalledWith('Please sign in to add a website');
	});

	it('any other failure gets the generic website message', () => {
		capturedMutationOptions.onError(new Error('boom'));
		expect(mockToastError).toHaveBeenCalledWith('Failed to add website. Please try again.');
	});
});
