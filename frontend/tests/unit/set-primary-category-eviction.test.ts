/**
 * useSetPrimaryCategory's onSuccess against a REAL QueryClient: the cached details row takes the
 * new category (an open or prefetched details modal shows it), and the library lists are
 * invalidated as before.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { QueryClient } from '@tanstack/svelte-query';
import { queryKeys } from '#lib/queries/keys.js';
import { useSetPrimaryCategory } from '#lib/queries/categories/useSetPrimaryCategory.js';
import { makeClient, seed, invalidationOutcome } from '../helpers/queryBudget';

let client: QueryClient;
let captured: any;

vi.mock('@tanstack/svelte-query', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@tanstack/svelte-query')>();
	return {
		...actual,
		createMutation: vi.fn((optionsFn: () => any) => {
			captured = optionsFn();
			return { mutate: vi.fn(), isPending: false };
		}),
		useQueryClient: () => client,
	};
});

vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('#lib/queries/client.js', () => ({ graphqlRequest: vi.fn() }));

const politics = {
	id: '3',
	wikidataQid: 'Q7163',
	label: 'Politics',
	description: '',
	entityType: '',
	wikipediaUrl: null,
};

describe('useSetPrimaryCategory onSuccess', () => {
	beforeEach(() => {
		client = makeClient();
		captured = undefined;
		useSetPrimaryCategory();
	});

	it('merges the new category into the cached details row and leaves other rows alone', async () => {
		const row = queryKeys.content.row('1');
		const other = queryKeys.content.row('2');
		const cached = { id: '1', name: 'Video', description: 'kept', primaryCategory: null };
		seed(client, row, { contentByID: cached });
		seed(client, other, { contentByID: { id: '2', primaryCategory: null } });

		await captured.onSuccess({ setPrimaryCategory: { id: '1', name: 'Video', primaryCategory: politics } });

		expect(client.getQueryData(row)).toEqual({ contentByID: { ...cached, primaryCategory: politics } });
		expect(client.getQueryData(other)).toEqual({ contentByID: { id: '2', primaryCategory: null } });
	});

	it('still invalidates the library lists', async () => {
		const list = queryKeys.content.list({ first: 50, fields: '' });
		seed(client, list, { content: { items: [], totalCount: 0 } });

		await captured.onSuccess({ setPrimaryCategory: { id: '1', name: 'Video', primaryCategory: politics } });

		expect(invalidationOutcome(client, [list]).invalidated).toEqual([list]);
	});
});
