/**
 * Cache-contract tests for useFetchPerspective (frontend/CLAUDE.md → "Query caching & call
 * budget"). The hook runs for real against a REAL QueryClient; only the network is mocked, so
 * `graphqlRequest` call counts are the fetches.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { QueryClient } from '@tanstack/svelte-query';
import { makeClient } from '../helpers/queryBudget';
import type { PerspectiveItem } from '#lib/queries/perspectives/index.js';

const { graphqlRequest } = vi.hoisted(() => ({ graphqlRequest: vi.fn() }));
let client: QueryClient;

vi.mock('@tanstack/svelte-query', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@tanstack/svelte-query')>();
	return { ...actual, useQueryClient: () => client };
});
vi.mock('#lib/queries/client.js', () => ({ graphqlRequest }));

import { useFetchPerspective } from '#lib/queries/perspectives/useFetchPerspective.js';

function perspective(id: string): PerspectiveItem {
	return {
		id,
		userID: '7',
		contentID: '42',
		quality: 5000,
		agreement: null,
		importance: null,
		confidence: null,
		like: null,
		review: null,
		privacy: 'PRIVATE',
		description: null,
		primaryPerspectiveID: null,
		relatedPerspectiveIDs: null,
		customFields: null,
		feelings: null,
		createdAt: '2026-01-01T00:00:00Z',
		updatedAt: '2026-01-01T00:00:00Z',
	};
}

describe('useFetchPerspective cache contract', () => {
	beforeEach(() => {
		client = makeClient();
		graphqlRequest.mockReset();
	});

	it('a repeat lookup of the same perspective inside staleTime costs no request', async () => {
		graphqlRequest.mockResolvedValue({ perspectiveByID: perspective('900') });
		const fetchPerspective = useFetchPerspective();

		await fetchPerspective('900');
		await fetchPerspective('900');

		expect(graphqlRequest).toHaveBeenCalledTimes(1);
	});

	it('resolves to null when the server has no readable row, so the caller can refuse to open a create form', async () => {
		graphqlRequest.mockResolvedValue({ perspectiveByID: null });

		await expect(useFetchPerspective()('900')).resolves.toBeNull();
	});
});
