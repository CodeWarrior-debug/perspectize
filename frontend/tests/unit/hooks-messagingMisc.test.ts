import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
	mockGraphql: vi.fn(),
	mockSetQueryData: vi.fn(),
	mockInvalidate: vi.fn(),
	mockGoto: vi.fn(),
	mockToastSuccess: vi.fn(),
	mockToastError: vi.fn(),
	captures: [] as any[],
}));

vi.mock('@tanstack/svelte-query', () => ({
	createMutation: vi.fn((fn: () => any) => {
		mocks.captures.push(fn());
		return { mutate: vi.fn() };
	}),
	useQueryClient: vi.fn(() => ({
		setQueryData: mocks.mockSetQueryData,
		invalidateQueries: mocks.mockInvalidate,
	})),
}));
vi.mock('#lib/queries/client.js', () => ({ graphqlRequest: (...a: unknown[]) => mocks.mockGraphql(...a) }));
vi.mock('$app/navigation', () => ({ goto: mocks.mockGoto }));
vi.mock('svelte-sonner', () => ({ toast: { success: mocks.mockToastSuccess, error: mocks.mockToastError } }));

import { useSetTyping } from '#lib/queries/messaging/useSetTyping.js';
import { SET_TYPING } from '#lib/queries/messaging/index.js';

describe('thin messaging mutation hooks', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.captures = [];
	});

	it('useSetTyping forwards threadId/typing and never toasts on error', async () => {
		useSetTyping();
		const opts = mocks.captures[0];
		mocks.mockGraphql.mockResolvedValue({ setTyping: true });
		await opts.mutationFn({ threadId: 't1', typing: true });
		expect(mocks.mockGraphql).toHaveBeenCalledWith(SET_TYPING, { threadId: 't1', typing: true });
		opts.onError?.(new Error('x'));
		expect(mocks.mockToastError).not.toHaveBeenCalled();
	});
});
