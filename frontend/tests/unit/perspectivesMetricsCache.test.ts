import { describe, it, expect, vi, beforeEach } from 'vitest';
import { hashKey, type QueryClient } from '@tanstack/svelte-query';
import { queryKeys } from '#lib/queries/keys.js';
import {
	METRICS_STALE_TIME_MS,
	type ContentMetricsArgs,
	type PerspectivesPageArgs,
} from '#lib/queries/metrics/index.js';
import { contentMetricsQueryKey, useContentMetrics } from '#lib/queries/metrics/useContentMetrics.js';
import { perspectivesPageQueryKey, usePerspectivesPage } from '#lib/queries/metrics/usePerspectivesPage.js';
import {
	invalidateAllPerspectiveLists,
	settleCreate,
	settleDelete,
	settleUpdate,
} from '#lib/queries/perspectives/perspectiveCache.js';
import { evictAfterContentCreated } from '#lib/queries/content/contentCreatedEviction.js';
import { importItemsOnSuccess } from '#lib/queries/imports/useImportItems.js';
import { graphqlRequest } from '#lib/queries/client.js';
import type { PerspectiveItem } from '#lib/queries/perspectives/index.js';
import { countingFetch, invalidationOutcome, makeClient, mountConsumers, seed } from '../helpers/queryBudget';

let client: QueryClient;
let capturedQueryOptions: (() => any) | undefined;
let capturedMutationOptions: any;

const authState = vi.hoisted(() => ({ isLoaded: true, userId: 'viewer_1' as string | null }));

vi.mock('@tanstack/svelte-query', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@tanstack/svelte-query')>();
	return {
		...actual,
		createQuery: vi.fn((optionsFn: () => any) => {
			capturedQueryOptions = optionsFn;
			return {};
		}),
		createMutation: vi.fn((optionsFn: () => any) => {
			capturedMutationOptions = optionsFn();
			return { mutate: vi.fn(), isPending: false };
		}),
		useQueryClient: () => client,
	};
});

vi.mock('#lib/auth/useAuthState.js', () => ({
	useAuthState: () => authState,
}));

vi.mock('svelte-sonner', () => ({
	toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

vi.mock('#lib/queries/client.js', () => ({
	graphqlRequest: vi.fn(),
}));

beforeEach(() => {
	client = makeClient();
	capturedQueryOptions = undefined;
	capturedMutationOptions = undefined;
	authState.isLoaded = true;
	authState.userId = 'viewer_1';
	vi.mocked(graphqlRequest).mockReset();
});

const baseContentMetricsArgs: ContentMetricsArgs = {
	columns: [{ metric: { metric: 'QUALITY' }, aggregator: 'AVG' }],
	filter: { search: '' },
	columnRanges: [],
	minContributors: 1,
	sort: { column: { metric: { metric: 'QUALITY' }, aggregator: 'AVG' }, order: 'DESC' },
	first: 25,
	after: null,
	includeTotalCount: true,
	scope: 'EVERYONE',
	gatherAll: true,
};

const basePerspectivesArgs: PerspectivesPageArgs = {
	first: 25,
	sortBy: 'UPDATED_AT',
	sortOrder: 'DESC',
	includeTotalCount: true,
	filter: { scope: 'PUBLIC' },
	extraMetrics: [],
};

describe('useContentMetrics & usePerspectivesPage deduplication and staleTime', () => {
	it('deduplicates 3 consumers of useContentMetrics into 1 network call and reuses within 45s staleTime', async () => {
		vi.mocked(graphqlRequest).mockResolvedValue({
			contentMetrics: { scope: 'EVERYONE', totalCount: 0, pageInfo: {}, items: [] },
		});
		useContentMetrics(() => baseContentMetricsArgs);
		const opts = capturedQueryOptions!();
		expect(opts.staleTime).toBe(METRICS_STALE_TIME_MS);
		expect(opts.staleTime).toBe(45_000);

		const fetcher = countingFetch({ contentMetrics: { scope: 'EVERYONE', totalCount: 0, pageInfo: {}, items: [] } });
		const stop1 = await mountConsumers(
			client,
			{ queryKey: opts.queryKey, queryFn: fetcher, staleTime: opts.staleTime },
			3,
		);
		expect(fetcher.fetches()).toBe(1);
		stop1();

		const stop2 = await mountConsumers(
			client,
			{ queryKey: opts.queryKey, queryFn: fetcher, staleTime: opts.staleTime },
			1,
		);
		expect(fetcher.fetches()).toBe(1);
		stop2();

		// Also verify queryFn delegates to graphqlRequest with matching variables.
		await opts.queryFn();
		expect(graphqlRequest).toHaveBeenCalledTimes(1);
	});

	it('deduplicates 3 consumers of usePerspectivesPage into 1 network call and reuses within 45s staleTime', async () => {
		vi.mocked(graphqlRequest).mockResolvedValue({
			perspectives: { totalCount: 0, pageInfo: {}, items: [] },
		});
		usePerspectivesPage(() => basePerspectivesArgs);
		const opts = capturedQueryOptions!();
		expect(opts.staleTime).toBe(45_000);

		const fetcher = countingFetch({ perspectives: { totalCount: 0, pageInfo: {}, items: [] } });
		const stop1 = await mountConsumers(
			client,
			{ queryKey: opts.queryKey, queryFn: fetcher, staleTime: opts.staleTime },
			3,
		);
		expect(fetcher.fetches()).toBe(1);
		stop1();

		const stop2 = await mountConsumers(
			client,
			{ queryKey: opts.queryKey, queryFn: fetcher, staleTime: opts.staleTime },
			1,
		);
		expect(fetcher.fetches()).toBe(1);
		stop2();

		await opts.queryFn();
		expect(graphqlRequest).toHaveBeenCalledTimes(1);
	});

	it('respects the enabled getter', () => {
		useContentMetrics(
			() => baseContentMetricsArgs,
			() => false,
		);
		expect(capturedQueryOptions!().enabled).toBe(false);

		usePerspectivesPage(
			() => basePerspectivesArgs,
			() => false,
		);
		expect(capturedQueryOptions!().enabled).toBe(false);
	});
});

describe('query key hashKey sensitivity', () => {
	it('contentMetricsQueryKey hashes equal for equal inputs and changes on every variable', () => {
		const baseline = hashKey(contentMetricsQueryKey(baseContentMetricsArgs, 'viewer_1'));
		expect(hashKey(contentMetricsQueryKey({ ...baseContentMetricsArgs }, 'viewer_1'))).toBe(baseline);

		const variants: Array<[string, Partial<ContentMetricsArgs>, string | null]> = [
			['column metric', { columns: [{ metric: { metric: 'CLARITY' }, aggregator: 'AVG' }] }, 'viewer_1'],
			['column aggregator', { columns: [{ metric: { metric: 'QUALITY' }, aggregator: 'MEDIAN' }] }, 'viewer_1'],
			['filter', { filter: { search: 'bayes' } }, 'viewer_1'],
			[
				'columnRanges',
				{ columnRanges: [{ column: { metric: { metric: 'QUALITY' }, aggregator: 'AVG' }, min: 6000 }] },
				'viewer_1',
			],
			['minContributors', { minContributors: 0 }, 'viewer_1'],
			['sort', { sort: { contentField: 'NAME', order: 'ASC' } }, 'viewer_1'],
			['first', { first: 50 }, 'viewer_1'],
			['after', { after: 'cursor_2' }, 'viewer_1'],
			['last/before', { first: undefined, last: 25, before: 'cursor_1' }, 'viewer_1'],
			['includeTotalCount', { includeTotalCount: false }, 'viewer_1'],
			['scope', { scope: 'MINE' }, 'viewer_1'],
			['gatherAll', { gatherAll: false }, 'viewer_1'],
			['viewerId', {}, 'viewer_2'],
			['anonymous viewerId', {}, null],
		];

		for (const [label, patch, viewer] of variants) {
			const changed = hashKey(contentMetricsQueryKey({ ...baseContentMetricsArgs, ...patch }, viewer));
			expect(changed, label).not.toBe(baseline);
		}
	});

	it('perspectivesPageQueryKey hashes equal for equal inputs and changes on every variable', () => {
		const baseline = hashKey(perspectivesPageQueryKey(basePerspectivesArgs, 'viewer_1'));
		expect(hashKey(perspectivesPageQueryKey({ ...basePerspectivesArgs }, 'viewer_1'))).toBe(baseline);

		const variants: Array<[string, Partial<PerspectivesPageArgs>, string | null]> = [
			['first', { first: 50 }, 'viewer_1'],
			['after', { after: 'cur_2' }, 'viewer_1'],
			['last/before', { first: undefined, last: 25, before: 'cur_1' }, 'viewer_1'],
			['sortBy', { sortBy: 'CREATED_AT' }, 'viewer_1'],
			['sortOrder', { sortOrder: 'ASC' }, 'viewer_1'],
			['includeTotalCount', { includeTotalCount: false }, 'viewer_1'],
			['filter', { filter: { scope: 'MINE' } }, 'viewer_1'],
			['metricSort', { metricSort: { metric: { metric: 'CLARITY' }, order: 'DESC' } }, 'viewer_1'],
			['extraMetrics', { extraMetrics: [{ metric: 'CLARITY' }] }, 'viewer_1'],
			['viewerId', {}, 'viewer_2'],
			['anonymous viewerId', {}, null],
		];

		for (const [label, patch, viewer] of variants) {
			const changed = hashKey(perspectivesPageQueryKey({ ...basePerspectivesArgs, ...patch }, viewer));
			expect(changed, label).not.toBe(baseline);
		}
	});
});

describe('real QueryClient invalidation contracts', () => {
	const metricsKey = contentMetricsQueryKey(baseContentMetricsArgs, 'viewer_1');
	const perspectivesPageKey = perspectivesPageQueryKey(basePerspectivesArgs, 'viewer_1');
	const untouchedKeys = [
		queryKeys.bible.passageText(1, 2),
		queryKeys.categories.search('ethics'),
		queryKeys.users.list(),
	];

	function samplePerspective(overrides: Partial<PerspectiveItem> = {}): PerspectiveItem {
		return {
			id: '501',
			userID: '42',
			contentID: '10',
			quality: 8000,
			agreement: 7000,
			importance: 6000,
			confidence: 9000,
			like: null,
			review: null,
			privacy: 'PUBLIC',
			description: null,
			primaryPerspectiveID: null,
			relatedPerspectiveIDs: null,
			customFields: null,
			feelings: null,
			createdAt: '2026-01-01T00:00:00Z',
			updatedAt: '2026-01-01T00:00:00Z',
			...overrides,
		};
	}

	it('perspective create, update, delete, and fallback invalidate metrics.lists and perspectives.byQueryLists', () => {
		for (const k of [metricsKey, perspectivesPageKey, ...untouchedKeys]) seed(client, k);
		settleCreate(client, { userID: 42, contentID: 10, quality: 8000 }, samplePerspective(), 'optimistic-1');
		expect(invalidationOutcome(client, [metricsKey, perspectivesPageKey, ...untouchedKeys])).toEqual({
			invalidated: [metricsKey, perspectivesPageKey],
			untouched: untouchedKeys,
		});

		client.clear();
		for (const k of [metricsKey, perspectivesPageKey, ...untouchedKeys]) seed(client, k);
		settleUpdate(client, samplePerspective({ quality: 9000 }));
		expect(invalidationOutcome(client, [metricsKey, perspectivesPageKey, ...untouchedKeys])).toEqual({
			invalidated: [metricsKey, perspectivesPageKey],
			untouched: untouchedKeys,
		});

		client.clear();
		for (const k of [metricsKey, perspectivesPageKey, ...untouchedKeys]) seed(client, k);
		settleDelete(client, '501', '10');
		expect(invalidationOutcome(client, [metricsKey, perspectivesPageKey, ...untouchedKeys])).toEqual({
			invalidated: [metricsKey, perspectivesPageKey],
			untouched: untouchedKeys,
		});

		client.clear();
		for (const k of [metricsKey, perspectivesPageKey, ...untouchedKeys]) seed(client, k);
		invalidateAllPerspectiveLists(client);
		expect(invalidationOutcome(client, [metricsKey, perspectivesPageKey, ...untouchedKeys])).toEqual({
			invalidated: [metricsKey, perspectivesPageKey],
			untouched: untouchedKeys,
		});
	});

	it('evictAfterContentCreated invalidates metrics.lists while leaving unrelated keys untouched', () => {
		for (const k of [metricsKey, ...untouchedKeys]) seed(client, k);
		evictAfterContentCreated(client);
		expect(invalidationOutcome(client, [metricsKey, ...untouchedKeys])).toEqual({
			invalidated: [metricsKey],
			untouched: untouchedKeys,
		});
	});

	it('useUpdateSourceData, useUpdateClaim, useDeleteClaim, and importItemsOnSuccess invalidate metrics.lists', async () => {
		for (const k of [metricsKey, ...untouchedKeys]) seed(client, k);
		const { useUpdateSourceData } = await import('#lib/queries/content/useUpdateSourceData.js');
		useUpdateSourceData();
		await capturedMutationOptions.onSuccess({ updateContentSourceData: { id: '10', name: 'Updated' } });
		expect(invalidationOutcome(client, [metricsKey, ...untouchedKeys])).toEqual({
			invalidated: [metricsKey],
			untouched: untouchedKeys,
		});

		client.clear();
		for (const k of [metricsKey, ...untouchedKeys]) seed(client, k);
		const { useUpdateClaim } = await import('#lib/queries/content/useUpdateClaim.js');
		useUpdateClaim();
		capturedMutationOptions.onSuccess({ updateClaim: { id: '10' } }, { id: '10', input: { text: 'Updated' } });
		expect(invalidationOutcome(client, [metricsKey, ...untouchedKeys])).toEqual({
			invalidated: [metricsKey],
			untouched: untouchedKeys,
		});

		client.clear();
		for (const k of [metricsKey, ...untouchedKeys]) seed(client, k);
		const { useDeleteClaim } = await import('#lib/queries/content/useDeleteClaim.js');
		useDeleteClaim();
		capturedMutationOptions.onSuccess({ deleteClaim: true }, { id: '10', keepAnonymous: false });
		expect(invalidationOutcome(client, [metricsKey, ...untouchedKeys])).toEqual({
			invalidated: [metricsKey],
			untouched: untouchedKeys,
		});

		client.clear();
		for (const k of [metricsKey, ...untouchedKeys]) seed(client, k);
		await importItemsOnSuccess(client, { jobId: '7', itemIds: ['1'] });
		expect(invalidationOutcome(client, [metricsKey, ...untouchedKeys])).toEqual({
			invalidated: [metricsKey],
			untouched: untouchedKeys,
		});
	});
});
