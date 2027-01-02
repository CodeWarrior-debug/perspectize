/**
 * Cache contract tests — the executable form of the "Query caching & call
 * budget" rules in frontend/CLAUDE.md. They run against a real QueryClient.
 *
 *  1. De-duplication: N consumers of one key cost one network call.
 *  2. Freshness: a consumer mounting inside staleTime costs zero calls.
 *  3. Key hygiene: every variable a queryFn sends changes the key hash (the
 *     ContentLibrary search-box bug), and equal inputs hash equal (no needless
 *     refetch from an unstable key).
 *  4. Eviction: a mutation's onSuccess evicts exactly the affected entries —
 *     and nothing else.
 *
 * Copy the shape of (4) for every new mutation hook; copy (1)-(2) for any hook
 * or component that introduces a new createQuery.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { hashKey, type QueryClient } from '@tanstack/svelte-query';
import { queryKeys } from '#lib/queries/keys.js';
import { countingFetch, invalidationOutcome, makeClient, mountConsumers, seed } from '../helpers/queryBudget';
import { preloadLazy } from '../helpers/warmUp';

let client: QueryClient;
let capturedDeleteOptions: any;

vi.mock('@tanstack/svelte-query', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@tanstack/svelte-query')>();
	return {
		...actual,
		createMutation: vi.fn((optionsFn: () => any) => {
			capturedDeleteOptions = optionsFn();
			return { mutate: vi.fn(), isPending: false };
		}),
		useQueryClient: () => client,
	};
});
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('#lib/queries/client.js', () => ({ graphqlRequest: vi.fn() }));

beforeEach(() => {
	client = makeClient();
	capturedDeleteOptions = undefined;
});

// The tests import these inside their bodies; load them once up front so the first
// test doesn't pay the module transform, which balloons under full-suite load (#728).
preloadLazy(
	() => import('#lib/queries/bible/useSetPassageDisplayTitle.js'),
	() => import('#lib/queries/content/useAddMovie.js'),
	() => import('#lib/queries/content/useUpdateSourceData.js'),
	() => import('#lib/queries/perspectives/useDeletePerspective.js'),
);

describe('de-duplication and freshness', () => {
	it('three consumers of one key cost one network call', async () => {
		const fetcher = countingFetch({ id: '3' });
		const stop = await mountConsumers(
			client,
			{ queryKey: queryKeys.content.detail('3'), queryFn: fetcher, staleTime: 60_000 },
			3,
		);
		expect(fetcher.fetches()).toBe(1);
		stop();
	});

	it('a consumer mounting inside staleTime does not refetch', async () => {
		const fetcher = countingFetch({ id: '3' });
		const options = { queryKey: queryKeys.content.detail('3'), queryFn: fetcher, staleTime: 60_000 };

		(await mountConsumers(client, options, 1))();
		(await mountConsumers(client, options, 1))(); // e.g. navigating away and back

		expect(fetcher.fetches()).toBe(1);
	});

	it('with no staleTime (the default 0) every remount refetches — set one deliberately', async () => {
		const fetcher = countingFetch({ id: '3' });
		const options = { queryKey: queryKeys.content.detail('3'), queryFn: fetcher };

		(await mountConsumers(client, options, 1))();
		(await mountConsumers(client, options, 1))();

		expect(fetcher.fetches()).toBe(2);
	});
});

describe('query key hygiene', () => {
	const base = { sortBy: 'UPDATED_AT', sortOrder: 'DESC', search: '', first: 50, fields: '' };

	it('structurally equal filters hash equal (a stable key does not refetch)', () => {
		expect(hashKey(queryKeys.content.list({ ...base }))).toBe(hashKey(queryKeys.content.list({ ...base })));
	});

	it('property order does not change the hash', () => {
		const a = queryKeys.content.list({ fields: '', sortBy: 'A', first: 1 });
		const b = queryKeys.content.list({ fields: '', first: 1, sortBy: 'A' });
		expect(hashKey(a)).toBe(hashKey(b));
	});

	it.each([
		['sortBy', { sortBy: 'NAME' }],
		['sortOrder', { sortOrder: 'ASC' }],
		['search', { search: 'x' }],
		['searchFields', { searchFields: ['name'] }],
		['first', { first: 10 }],
		['after', { after: 'cursor:9' }],
		['filter', { filter: { contentType: 'YOUTUBE' } }],
		['mode', { mode: 'all' }],
		['sorts', { sorts: [{ field: 'NAME', order: 'ASC' }] }],
		['fields', { fields: 'LibCol_tags' }],
	])('changing %s changes the content list key', (_name, change) => {
		expect(hashKey(queryKeys.content.list({ ...base, ...change }))).not.toBe(
			hashKey(queryKeys.content.list({ ...base })),
		);
	});

	it('detail, banner and row keys for one id never collide', () => {
		const hashes = [queryKeys.content.detail('3'), queryKeys.content.banner('3'), queryKeys.content.row('3')].map((k) =>
			hashKey(k),
		);
		expect(new Set(hashes).size).toBe(3);
	});

	it('the viewer-scoped aggregates key is per viewer: two viewers never share a cache entry', () => {
		const forViewer = (viewer: string | null) => hashKey(queryKeys.content.aggregates('3', viewer));
		expect(forViewer('user_admin')).not.toBe(forViewer('user_member'));
		expect(forViewer('user_admin')).not.toBe(forViewer(null));
		expect(forViewer(null)).toBe(forViewer(null));
	});

	it('a viewer-scoped aggregates entry is evicted by the content detail prefix (mutations still reach it)', () => {
		const aggregatesAdmin = queryKeys.content.aggregates('3', 'user_admin');
		const aggregatesMember = queryKeys.content.aggregates('3', 'user_member');
		client.setQueryData(aggregatesAdmin, { contentByID: { id: '3', importedFrom: { id: '12', name: 'x' } } });
		client.setQueryData(aggregatesMember, { contentByID: { id: '3', importedFrom: null } });
		expect(client.getQueryData(aggregatesMember)).toEqual({ contentByID: { id: '3', importedFrom: null } });
		expect(client.getQueryData(queryKeys.content.aggregates('3', 'user_other'))).toBeUndefined();

		void client.invalidateQueries({ queryKey: queryKeys.content.detail('3') });

		expect(client.getQueryState(aggregatesAdmin)?.isInvalidated).toBe(true);
		expect(client.getQueryState(aggregatesMember)?.isInvalidated).toBe(true);
	});
});

describe('eviction: useDeletePerspective.onSuccess evicts exactly what changed', () => {
	it('invalidates the affected entries and leaves unrelated caches alone', async () => {
		const affected = [
			queryKeys.perspectives.detail('7'),
			queryKeys.content.detail('3'),
			queryKeys.perspectives.listByContent(3),
			queryKeys.perspectives.listByUser(42),
		];
		const unrelated = [
			queryKeys.perspectives.detail('8'),
			queryKeys.content.detail('4'),
			queryKeys.content.list({ fields: '', first: 50 }),
			queryKeys.users.list(),
			queryKeys.messaging.threads.list(),
			queryKeys.bible.passageText(1, 2),
		];
		for (const k of [...affected, ...unrelated]) seed(client, k);

		const { useDeletePerspective } = await import('#lib/queries/perspectives/useDeletePerspective.js');
		useDeletePerspective();
		capturedDeleteOptions.onSuccess({ deletePerspective: true }, { id: '7', contentID: '3' });

		const outcome = invalidationOutcome(client, [...affected, ...unrelated]);
		expect(outcome.invalidated).toEqual(affected);
		expect(outcome.untouched).toEqual(unrelated);
	});
});

describe.each([
	{
		hook: 'useCreateClaim',
		load: () => import('#lib/queries/content/useCreateClaim.js').then((m) => m.useCreateClaim),
		succeed: (o: any) => o.onSuccess({ createClaim: { id: '1' } }),
	},
	{
		hook: 'useOpenPassage',
		load: () => import('#lib/queries/content/useOpenPassage.js').then((m) => m.useOpenPassage),
		succeed: (o: any) => o.onSuccess({ createContentFromPassage: null }),
	},
	{
		hook: 'useSetPrimaryCategory',
		load: () => import('#lib/queries/categories/useSetPrimaryCategory.js').then((m) => m.useSetPrimaryCategory),
		succeed: (o: any) => o.onSuccess({ setPrimaryCategory: null }),
	},
])('eviction: $hook.onSuccess evicts the content and metrics lists, nothing else', ({ load, succeed }) => {
	it("invalidates both grids' lists and leaves details and unrelated caches alone", async () => {
		const affected = [queryKeys.content.list({ fields: '', first: 50 }), queryKeys.metrics.list({ columns: [] })];
		const unrelated = [queryKeys.content.detail('3'), queryKeys.users.list()];
		for (const k of [...affected, ...unrelated]) seed(client, k);

		const useHook = await load();
		useHook();
		await succeed(capturedDeleteOptions);

		const outcome = invalidationOutcome(client, [...affected, ...unrelated]);
		expect(outcome.invalidated).toEqual(affected);
		expect(outcome.untouched).toEqual(unrelated);
	});
});

describe('eviction: useSetPassageDisplayTitle.onSuccess patches in place, evicts nothing', () => {
	it('updates only that passage in cached lists/rows and invalidates no entry', async () => {
		const listKey = queryKeys.content.list({ fields: '', first: 50 });
		const rowKey = queryKeys.content.row('3');
		const aggregatesKey = queryKeys.content.aggregates('3', null);
		const otherRowKey = queryKeys.content.row('4');
		const unrelated = [
			queryKeys.perspectives.listByContent(3),
			queryKeys.users.list(),
			queryKeys.bible.passageText(1, 2),
		];
		seed(client, listKey, {
			content: {
				items: [
					{ id: '3', displayTitle: null },
					{ id: '4', displayTitle: 'Other' },
				],
			},
		});
		seed(client, rowKey, { contentByID: { id: '3', name: 'Genesis 1:1', displayTitle: null } });
		const aggregates = { contentByID: { id: '3', perspectiveCount: 2 } };
		seed(client, aggregatesKey, aggregates);
		const otherRow = { contentByID: { id: '4', displayTitle: 'Other' } };
		seed(client, otherRowKey, otherRow);
		for (const k of unrelated) seed(client, k);

		const { useSetPassageDisplayTitle } = await import('#lib/queries/bible/useSetPassageDisplayTitle.js');
		useSetPassageDisplayTitle();
		capturedDeleteOptions.onSuccess(
			{ setPassageDisplayTitle: { id: '3', displayTitle: 'Creation' } },
			{ contentID: '3', title: 'Creation' },
		);

		const all = [listKey, rowKey, aggregatesKey, otherRowKey, ...unrelated];
		expect(invalidationOutcome(client, all).invalidated).toEqual([]);

		expect(client.getQueryData<any>(listKey).content.items).toEqual([
			{ id: '3', displayTitle: 'Creation' },
			{ id: '4', displayTitle: 'Other' },
		]);
		expect(client.getQueryData<any>(rowKey).contentByID.displayTitle).toBe('Creation');
		// Entries without this passage's title come back as the same object: no re-render.
		expect(client.getQueryData(aggregatesKey)).toBe(aggregates);
		expect(client.getQueryData(otherRowKey)).toBe(otherRow);
	});
});

describe('eviction: useUpdateSourceData.onSuccess merges the refreshed row, marks lists stale, leaves the rest', () => {
	it('keeps list-only fields on the refreshed row and touches no other key', async () => {
		const affected = [
			queryKeys.content.list({ fields: '', first: 50 }),
			queryKeys.content.list({ fields: '', first: 10, search: 'matrix' }),
		];
		const unrelated = [
			queryKeys.content.detail('603'),
			queryKeys.perspectives.listByContent(603),
			queryKeys.users.list(),
		];
		const movieRow = {
			id: '603',
			name: 'The Matrix',
			contentType: 'MOVIE',
			updatedAt: '2026-03-01T00:00:00Z',
			primaryCategory: { id: '1', label: 'Film' },
			movie: { runtimeMinutes: 136 },
		};
		const otherRow = { id: '4', name: 'Other', contentType: 'YOUTUBE_VIDEO', updatedAt: '2026-03-01T00:00:00Z' };
		for (const k of affected) seed(client, k, { content: { items: [movieRow, otherRow], totalCount: 2 } });
		for (const k of unrelated) seed(client, k);

		const { useUpdateSourceData } = await import('#lib/queries/content/useUpdateSourceData.js');
		useUpdateSourceData();
		await capturedDeleteOptions.onSuccess({
			updateContentSourceData: {
				id: '603',
				name: 'The Matrix',
				contentType: 'MOVIE',
				updatedAt: '2026-11-20T00:00:00Z',
				movie: { runtimeMinutes: 137 },
			},
		});

		for (const k of affected) {
			const items = (client.getQueryData(k) as any).content.items;
			expect(items[0]).toEqual({ ...movieRow, updatedAt: '2026-11-20T00:00:00Z', movie: { runtimeMinutes: 137 } });
			expect(items[1]).toEqual(otherRow);
		}
		const outcome = invalidationOutcome(client, [...affected, ...unrelated]);
		expect(outcome.invalidated).toEqual(affected);
		expect(outcome.untouched).toEqual(unrelated);
	});
});

describe('eviction: useAddMovie.onSuccess invalidates content lists only', () => {
	it('marks every content list stale and leaves details, rows and other domains alone', async () => {
		const affected = [
			queryKeys.content.list({ fields: '', first: 50 }),
			queryKeys.content.list({ fields: '', first: 10, search: 'matrix' }),
		];
		const unrelated = [
			queryKeys.content.detail('3'),
			queryKeys.content.row('3'),
			queryKeys.perspectives.listByContent(3),
			queryKeys.users.list(),
			queryKeys.bible.passageText(1, 2),
		];
		for (const k of [...affected, ...unrelated]) seed(client, k);

		const { useAddMovie } = await import('#lib/queries/content/useAddMovie.js');
		useAddMovie();
		capturedDeleteOptions.onSuccess({ createContentFromMovie: { id: '9', name: 'The Matrix', contentType: 'MOVIE' } });

		const outcome = invalidationOutcome(client, [...affected, ...unrelated]);
		expect(outcome.invalidated).toEqual(affected);
		expect(outcome.untouched).toEqual(unrelated);
	});
});
