/**
 * Cache contract for useContentDetails (query-budget rules in frontend/CLAUDE.md).
 * The hook's real options are captured from createQuery and driven through a REAL
 * QueryClient: de-duplication (Activity deep link + Plan "View content" share one
 * call), freshness (a remount inside staleTime is free), key hygiene (the id is in
 * the key), the `enabled` gate, the Library details modal (list row first, then the
 * full row) and the row-hover prefetch (shares the details entry and its staleTime).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { hashKey, QueryObserver, type QueryClient } from '@tanstack/svelte-query';
import { queryKeys } from '#lib/queries/keys.js';
import { countingFetch, makeClient, mountConsumers } from '../helpers/queryBudget';

let captured: any;
const request = vi.fn();

vi.mock('@tanstack/svelte-query', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@tanstack/svelte-query')>();
	return {
		...actual,
		createQuery: vi.fn((optionsFn: () => any) => {
			captured = optionsFn();
			return {};
		}),
		useQueryClient: () => client,
	};
});
vi.mock('#lib/queries/client.js', () => ({ graphqlRequest: (...args: unknown[]) => request(...args) }));

import {
	contentDetailsOptions,
	mergeIntoContentRow,
	useContentDetails,
	usePrefetchContentDetails,
} from '#lib/queries/content/useContentDetails.js';

let client: QueryClient;

beforeEach(() => {
	client = makeClient();
	captured = undefined;
	request.mockReset();
});

describe('useContentDetails cache contract', () => {
	it('keys the query by content id, so a different id is a different cache entry', () => {
		useContentDetails(() => '7');
		const key7 = captured.queryKey;
		useContentDetails(() => '8');
		expect(hashKey(captured.queryKey)).not.toBe(hashKey(key7));
		expect(key7).toEqual(queryKeys.content.row('7'));
	});

	it('sends the id it is keyed on', async () => {
		request.mockResolvedValue({ content: { id: '7' } });
		useContentDetails(() => '7');
		await captured.queryFn();
		expect(request).toHaveBeenCalledWith(expect.anything(), { id: '7' });
	});

	it('three consumers (Activity deep link + Plan view content) cost one network call', async () => {
		useContentDetails(() => '7');
		const fetcher = countingFetch({ content: { id: '7' } });
		const stop = await mountConsumers(
			client,
			{ queryKey: captured.queryKey, queryFn: fetcher, staleTime: captured.staleTime },
			3,
		);
		expect(fetcher.fetches()).toBe(1);
		stop();
	});

	it('has a deliberate staleTime, so a remount inside it does not refetch', async () => {
		useContentDetails(() => '7');
		expect(captured.staleTime).toBeGreaterThan(0);
		const fetcher = countingFetch({ content: { id: '7' } });
		const options = { queryKey: captured.queryKey, queryFn: fetcher, staleTime: captured.staleTime };

		(await mountConsumers(client, options, 1))();
		(await mountConsumers(client, options, 1))();

		expect(fetcher.fetches()).toBe(1);
	});

	it('does not fetch without an id, or when the caller already has the row', () => {
		useContentDetails(() => null);
		expect(captured.enabled).toBe(false);

		useContentDetails(
			() => '7',
			() => false,
		);
		expect(captured.enabled).toBe(false);

		useContentDetails(() => '7');
		expect(captured.enabled).toBe(true);
	});

	it('details opened on a loaded list row: one fetch, the list row until it resolves, then the full row', async () => {
		const listRow = { id: '7', name: 'Row' };
		const fullRow = { id: '7', name: 'Row', description: 'Full text', tags: ['a'] };
		let resolve!: (v: unknown) => void;
		request.mockImplementation(() => new Promise((r) => (resolve = r)));

		// ContentLibrary passes no `enabled` gate: the full row is fetched whenever an id is set.
		useContentDetails(() => '7');
		expect(captured.enabled).toBe(true);
		const fetcher = vi.fn(captured.queryFn as () => Promise<{ contentByID: unknown }>);
		const observer = new QueryObserver(client, {
			queryKey: captured.queryKey,
			queryFn: fetcher,
			staleTime: captured.staleTime,
		});
		const unsubscribe = observer.subscribe(() => {});
		// The modal's source, as ContentLibrary derives it.
		const shown = () => observer.getCurrentResult().data?.contentByID ?? listRow;

		expect(shown()).toBe(listRow);
		resolve({ contentByID: fullRow });
		await vi.waitFor(() => expect(shown()).toEqual(fullRow));
		expect(fetcher).toHaveBeenCalledTimes(1);
		expect(request).toHaveBeenCalledWith(expect.anything(), { id: '7' });
		unsubscribe();
	});
});

describe('usePrefetchContentDetails', () => {
	it('prefetches into the same entry the details query reads, with the same staleTime', () => {
		useContentDetails(() => '7');
		const options = contentDetailsOptions('7');
		expect(options.queryKey).toEqual(captured.queryKey);
		expect(options.staleTime).toBe(captured.staleTime);
	});

	it('one prefetch per id; a second inside staleTime makes no call, and details then read it free', async () => {
		request.mockResolvedValue({ contentByID: { id: '7' } });
		const prefetch = usePrefetchContentDetails();

		prefetch('7');
		await vi.waitFor(() => expect(client.getQueryData(queryKeys.content.row('7'))).toBeDefined());
		prefetch('7');
		await Promise.resolve();
		expect(request).toHaveBeenCalledTimes(1);

		useContentDetails(() => '7');
		(await mountConsumers(client, { ...captured, queryFn: captured.queryFn }, 1))();
		expect(request).toHaveBeenCalledTimes(1);
	});
});

it('an older detail response cannot overwrite the content mutation fields', async () => {
	const key = queryKeys.content.row('7');
	const full = { id: '7', name: 'Title', description: 'Full description' };
	client.setQueryData(key, { contentByID: full });
	let resolve!: (data: unknown) => void;
	const read = client.fetchQuery({
		queryKey: key,
		queryFn: () => new Promise((r) => (resolve = r)),
	}).catch(() => undefined);
	await mergeIntoContentRow(client, { id: '7', name: 'Refreshed title' });
	resolve({ contentByID: full });
	await read;
	expect(client.getQueryData(key)).toEqual({ contentByID: { ...full, name: 'Refreshed title' } });
});
