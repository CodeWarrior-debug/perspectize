/**
 * Cache contract for the import staging hooks (frontend/CLAUDE.md, "Query
 * caching & call budget"), against a real QueryClient.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import { hashKey, type QueryClient } from '@tanstack/svelte-query';
import { queryKeys } from '#lib/queries/keys.js';
import {
	IMPORT_JOB_POLL_MS,
	IMPORT_JOB_STALE_TIME_MS,
	IMPORT_LISTING_PROGRESS,
	type ImportItem,
	type ImportJob,
	type ImportJobResponse,
	type ImportListingProgress,
} from '#lib/queries/imports/index.js';
import { importJobIsBusy, useImportJob } from '#lib/queries/imports/useImportJob.js';
import { importItemsOnSuccess } from '#lib/queries/imports/useImportItems.js';
import { useImportJobs } from '#lib/queries/imports/useImportJobs.js';
import {
	createImportJobOnSuccess,
	importJobChangedOnSuccess,
	updateImportJobDescriptionOnSuccess,
} from '#lib/queries/imports/useImportJobMutations.js';
import { patchExcluded } from '#lib/queries/imports/useSetImportItemsExcluded.js';
import { useImportItemDetails } from '#lib/queries/imports/useImportItemDetails.js';
import { graphqlRequest } from '#lib/queries/client.js';
import ImportListingProbe from '../helpers/ImportListingProbe.svelte';
import { countingFetch, invalidationOutcome, makeClient, mountConsumers, seed } from '../helpers/queryBudget';

let client: QueryClient;
let captured: any;

const ws = vi.hoisted(() => ({
	subscribe: vi.fn(),
	handlers: undefined as any,
	dispose: vi.fn(),
	status: { value: 'connected' as 'connecting' | 'connected' | 'closed' },
}));

vi.mock('#lib/messaging/ws-client.svelte.js', () => ({
	subscribeGraphql: (payload: unknown, handlers: unknown) => {
		ws.subscribe(payload);
		ws.handlers = handlers;
		return ws.dispose;
	},
	wsStatus: ws.status,
}));

vi.mock('@tanstack/svelte-query', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@tanstack/svelte-query')>();
	return {
		...actual,
		createQuery: vi.fn((optionsFn: () => any) => {
			captured = optionsFn;
			return {};
		}),
		useQueryClient: () => client,
	};
});
vi.mock('#lib/queries/client.js', () => ({ graphqlRequest: vi.fn() }));

function item(overrides: Partial<ImportItem> = {}): ImportItem {
	return {
		id: '1',
		sourceId: '10',
		destinationType: 'YOUTUBE_VIDEO',
		externalId: 'abc',
		url: 'https://www.youtube.com/watch?v=abc',
		title: 'A video',
		facts: { kind: 'VIDEO' },
		position: 0,
		excluded: false,
		statsFetchedAt: '2026-10-27T12:00:00Z',
		inLibrary: false,
		contentId: null,
		importStatus: null,
		importError: null,
		importedAt: null,
		...overrides,
	};
}

function job(overrides: Partial<ImportJob> = {}): ImportJob {
	return {
		id: '7',
		name: 'Peterson',
		requestStatus: 'APPROVED',
		requestedBy: { id: '1', username: 'carmen' },
		reviewNote: null,
		reviewedAt: null,
		closedAt: null,
		description: null,
		createdAt: '2026-10-27T12:00:00Z',
		updatedAt: '2026-10-27T12:00:00Z',
		sources: [
			{
				id: '10',
				sourceType: 'YOUTUBE_CHANNEL',
				sourceRef: '@JordanBPeterson',
				title: 'Jordan B Peterson',
				url: null,
				role: null,
				destinationType: 'YOUTUBE_VIDEO',
				status: 'READY',
				statusDetail: null,
				itemCount: 1,
				fetchedAt: null,
			},
		],
		items: [item()],
		...overrides,
	};
}

beforeEach(() => {
	client = makeClient();
	captured = undefined;
	vi.mocked(graphqlRequest).mockReset();
	ws.subscribe.mockClear();
	ws.dispose.mockClear();
	ws.status.value = 'closed'; // the real wsStatus starts closed
});

function listing(
	listingNow: boolean,
	updatedAt = '2026-11-04T12:00:00Z',
): { importListingProgress: ImportListingProgress } {
	return {
		importListingProgress: {
			jobId: '7',
			listing: listingNow,
			sources: [{ sourceId: '10', staged: 12, batches: 1, status: listingNow ? 'LISTING' : 'READY' }],
			updatedAt,
		},
	};
}

describe('useImportJob', () => {
	it('keys each import separately and sends the id it is keyed on', () => {
		useImportJob(() => '7');
		const opts = captured();
		expect(opts.queryKey).toEqual(queryKeys.imports.detail('7'));
		expect(hashKey(queryKeys.imports.detail('7'))).not.toBe(hashKey(queryKeys.imports.detail('8')));
		expect(opts.staleTime).toBe(IMPORT_JOB_STALE_TIME_MS);
	});

	it('is disabled until signed in and for an empty id', () => {
		useImportJob(
			() => '7',
			() => false,
		);
		expect(captured().enabled).toBe(false);
		useImportJob(() => '');
		expect(captured().enabled).toBe(false);
	});

	it('three consumers of one sheet cost one network call', async () => {
		vi.mocked(graphqlRequest).mockResolvedValue({ importJob: job() } satisfies ImportJobResponse);
		useImportJob(() => '7');
		const { queryKey, queryFn, staleTime } = captured();
		const stop = await mountConsumers(client, { queryKey, queryFn, staleTime }, 3);
		expect(graphqlRequest).toHaveBeenCalledTimes(1);
		expect(vi.mocked(graphqlRequest).mock.calls[0][1]).toEqual({ id: '7' });
		stop();
	});

	it('polls while a source is listing or a row is queued, and stops after', () => {
		useImportJob(() => '7');
		const interval = captured().refetchInterval as (q: { state: { data?: ImportJobResponse } }) => number | false;
		const listing = job({ sources: [{ ...job().sources[0], status: 'LISTING' }] });
		const queued = job({ items: [item({ importStatus: 'QUEUED' })] });
		const done = job({ items: [item({ importStatus: 'IMPORTED', inLibrary: true })] });

		expect(interval({ state: { data: { importJob: listing } } })).toBe(IMPORT_JOB_POLL_MS);
		expect(interval({ state: { data: { importJob: queued } } })).toBe(IMPORT_JOB_POLL_MS);
		expect(interval({ state: { data: { importJob: done } } })).toBe(false);
		expect(interval({ state: {} })).toBe(false);
		expect(importJobIsBusy(null)).toBe(false);
	});

	it('leaves importing rows to the live progress feed when it is connected', () => {
		const queued = job({ items: [item({ importStatus: 'QUEUED' })] });
		const listing = job({ sources: [{ ...job().sources[0], status: 'LISTING' }] });
		expect(importJobIsBusy(queued, true), 'importProgress reports the end').toBe(false);
		expect(importJobIsBusy(queued, false), 'fallback polling when the socket is down').toBe(true);
		expect(importJobIsBusy(listing, true), 'listing has no live feed, so it still polls').toBe(true);
	});
});

describe('useImportItemDetails', () => {
	it('is keyed per row and disabled with no row', () => {
		useImportItemDetails(() => '42');
		expect(captured().queryKey).toEqual(queryKeys.imports.itemDetails('42'));
		expect(captured().enabled).toBe(true);
		useImportItemDetails(() => '');
		expect(captured().enabled).toBe(false);
	});
});

describe('eviction: importItemsOnSuccess', () => {
	it("evicts that import's sheet and the Activity content lists, nothing else", async () => {
		const affected = [queryKeys.imports.detail('7'), queryKeys.content.list({ fields: '', first: 50 })];
		const untouched = [
			queryKeys.imports.detail('8'),
			queryKeys.imports.list(),
			queryKeys.imports.itemDetails('1'),
			queryKeys.content.detail('3'),
			queryKeys.users.list(),
		];
		for (const k of [...affected, ...untouched]) seed(client, k);

		await importItemsOnSuccess(client, { jobId: '7', itemIds: ['1', '2'] });

		const outcome = invalidationOutcome(client, [...affected, ...untouched]);
		expect(outcome.invalidated).toEqual(affected);
		expect(outcome.untouched).toEqual(untouched);
	});
});

describe('useImportJobs', () => {
	it('keys the list by includeClosed and sends it', () => {
		useImportJobs(
			() => true,
			() => true,
		);
		expect(captured().queryKey).toEqual(queryKeys.imports.list(true));
		useImportJobs();
		expect(captured().queryKey).toEqual(queryKeys.imports.list(false));
		expect(hashKey(queryKeys.imports.list(true))).not.toBe(hashKey(queryKeys.imports.list(false)));
	});
});

describe('eviction: requests, reviews and closing', () => {
	it('a new import or request evicts every imports list variant, nothing else', async () => {
		const affected = [queryKeys.imports.list(false), queryKeys.imports.list(true)];
		const untouched = [
			queryKeys.imports.detail('7'),
			queryKeys.imports.itemDetails('1'),
			queryKeys.content.list({ fields: '', first: 50 }),
		];
		for (const k of [...affected, ...untouched]) seed(client, k);
		await createImportJobOnSuccess(client);
		const outcome = invalidationOutcome(client, [...affected, ...untouched]);
		expect(outcome.invalidated).toEqual(affected);
		expect(outcome.untouched).toEqual(untouched);
	});

	it("reviewing or closing evicts the lists and that import's sheet only", async () => {
		const affected = [queryKeys.imports.list(false), queryKeys.imports.list(true), queryKeys.imports.detail('7')];
		const untouched = [
			queryKeys.imports.detail('8'),
			queryKeys.imports.itemDetails('1'),
			queryKeys.content.list({ fields: '', first: 50 }),
		];
		for (const k of [...affected, ...untouched]) seed(client, k);
		await importJobChangedOnSuccess(client, '7');
		const outcome = invalidationOutcome(client, [...affected, ...untouched]);
		expect(outcome.invalidated).toEqual(affected);
		expect(outcome.untouched).toEqual(untouched);
	});
});

describe('"don\'t import" patches the sheet in place', () => {
	it('marks only rows the server would change, without a refetch, and returns the old sheet', () => {
		const sheet = job({
			items: [
				item({ id: '1' }),
				item({ id: '2', importStatus: 'FAILED' }),
				item({ id: '3', importStatus: 'IMPORTED', inLibrary: true }),
				item({ id: '4' }),
			],
		});
		client.setQueryData(queryKeys.imports.detail('7'), { importJob: sheet });
		const before = client.getQueryState(queryKeys.imports.detail('7'))?.dataUpdateCount;

		const previous = patchExcluded(client, { jobId: '7', itemIds: ['1', '2', '3'], excluded: true });

		const after = client.getQueryData<ImportJobResponse>(queryKeys.imports.detail('7'))!.importJob!;
		expect(after.items.map((i) => i.excluded)).toEqual([true, true, false, false]);
		expect(previous?.importJob?.items.every((i) => !i.excluded)).toBe(true);
		expect(client.getQueryState(queryKeys.imports.detail('7'))?.isInvalidated).toBe(false);
		expect(client.getQueryState(queryKeys.imports.detail('7'))?.dataUpdateCount).toBe((before ?? 0) + 1);
	});

	it('does nothing for a sheet that is not cached', () => {
		expect(patchExcluded(client, { jobId: '99', itemIds: ['1'], excluded: true })).toBeUndefined();
	});
});

describe('useImportListingProgress', () => {
	it('the subscription is not opened for a non-admin (enabled false), and is opened for an admin', () => {
		render(ImportListingProbe, { props: { jobId: '7', enabled: false } });
		flushSync();
		expect(ws.subscribe, 'a non-admin would get Forbidden').not.toHaveBeenCalled();

		render(ImportListingProbe, { props: { jobId: '7', enabled: true } });
		flushSync();
		expect(ws.subscribe).toHaveBeenCalledWith({ query: IMPORT_LISTING_PROGRESS, variables: { jobId: '7' } });
	});

	it('a finished snapshot seen on open is not live (nothing to show), while a listing one is', () => {
		const { getByTestId, unmount } = render(ImportListingProbe, { props: { jobId: '7', enabled: true } });
		flushSync();
		ws.handlers.next(listing(false));
		flushSync();
		expect(getByTestId('probe-progress').textContent).toBe('idle');
		unmount();

		const again = render(ImportListingProbe, { props: { jobId: '7', enabled: true } });
		flushSync();
		ws.handlers.next(listing(true));
		flushSync();
		expect(again.getByTestId('probe-progress').textContent).toBe('live');
	});

	it('a run ending refetches the sheet and the imports lists exactly once, and no other key', async () => {
		const sheet = countingFetch({ importJob: job() });
		const openList = countingFetch({ importJobs: [] });
		const closedList = countingFetch({ importJobs: [] });
		const content = countingFetch({});
		await mountConsumers(client, { queryKey: queryKeys.imports.detail('7'), queryFn: sheet, staleTime: Infinity }, 1);
		await mountConsumers(
			client,
			{ queryKey: queryKeys.imports.list(false), queryFn: openList, staleTime: Infinity },
			1,
		);
		await mountConsumers(
			client,
			{ queryKey: queryKeys.imports.list(true), queryFn: closedList, staleTime: Infinity },
			1,
		);
		await mountConsumers(
			client,
			{ queryKey: queryKeys.content.list({ fields: '', first: 50 }), queryFn: content, staleTime: Infinity },
			1,
		);
		expect([sheet.fetches(), openList.fetches(), closedList.fetches(), content.fetches()]).toEqual([1, 1, 1, 1]);

		render(ImportListingProbe, { props: { jobId: '7', enabled: true } });
		flushSync();
		ws.handlers.next(listing(true, '2026-11-04T12:00:00Z'));
		ws.handlers.next(listing(true, '2026-11-04T12:00:01Z'));
		expect(sheet.fetches(), 'no refetch while the run is still going').toBe(1);

		ws.handlers.next(listing(false, '2026-11-04T12:00:02Z'));
		await vi.waitFor(() => expect(client.isFetching()).toBe(0));

		expect([sheet.fetches(), openList.fetches(), closedList.fetches()]).toEqual([2, 2, 2]);
		expect(content.fetches(), 'Activity content is not touched by a listing').toBe(1);
	});

	it('a finished run that was already over when the page opened refetches nothing', async () => {
		const sheet = countingFetch({ importJob: job() });
		await mountConsumers(client, { queryKey: queryKeys.imports.detail('7'), queryFn: sheet, staleTime: Infinity }, 1);
		render(ImportListingProbe, { props: { jobId: '7', enabled: true } });
		flushSync();
		ws.handlers.next(listing(false));
		await vi.waitFor(() => expect(client.isFetching()).toBe(0));
		expect(sheet.fetches()).toBe(1);
	});

	it('changing the job or unmounting disposes the subscription', () => {
		const { rerender, unmount } = render(ImportListingProbe, { props: { jobId: '7', enabled: true } });
		flushSync();
		expect(ws.dispose).not.toHaveBeenCalled();

		rerender({ jobId: '8', enabled: true });
		flushSync();
		expect(ws.dispose, 'the job-7 subscription is closed when the job changes').toHaveBeenCalledTimes(1);
		expect(ws.subscribe).toHaveBeenLastCalledWith({ query: IMPORT_LISTING_PROGRESS, variables: { jobId: '8' } });

		unmount();
		expect(ws.dispose, 'the job-8 subscription is closed on unmount').toHaveBeenCalledTimes(2);
	});
});

describe('eviction: editing a request description', () => {
	it("evicts every imports list and that import's sheet, nothing else", async () => {
		const affected = [queryKeys.imports.list(false), queryKeys.imports.list(true), queryKeys.imports.detail('7')];
		const untouched = [
			queryKeys.imports.detail('8'),
			queryKeys.imports.itemDetails('1'),
			queryKeys.content.list({ fields: '', first: 50 }),
		];
		for (const k of [...affected, ...untouched]) seed(client, k);

		await updateImportJobDescriptionOnSuccess(client, '7');

		const outcome = invalidationOutcome(client, [...affected, ...untouched]);
		expect(outcome.invalidated).toEqual(affected);
		expect(outcome.untouched).toEqual(untouched);
	});

	it("keeps the cached sheet's sources and rows: the mutation's own result (sources: []) is never written over it", async () => {
		const sheet = job({ items: [item({ id: '1' })] });
		client.setQueryData(queryKeys.imports.detail('7'), { importJob: sheet });
		const before = client.getQueryData<ImportJobResponse>(queryKeys.imports.detail('7'));

		await updateImportJobDescriptionOnSuccess(client, '7');

		const after = client.getQueryData<ImportJobResponse>(queryKeys.imports.detail('7'));
		expect(after).toBe(before);
		expect(after?.importJob?.sources).toHaveLength(1);
		expect(after?.importJob?.items).toHaveLength(1);
	});
});
