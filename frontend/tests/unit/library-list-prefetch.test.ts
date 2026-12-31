/**
 * Route prefetch of the Activity list (#636). Runs against a REAL QueryClient, and fakes only the
 * GraphQL transport (graphql-request), so the real client.ts paths run and the headers can be read.
 *
 * Covers: key parity with the consumer, one network call for prefetch + mounts, joining an
 * in-flight prefetch, skipping viewer-scoped requests, no Authorization header, recovery after a
 * failed prefetch, and the route load's demo/SSR skips.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { hashKey, QueryObserver, type QueryClient } from '@tanstack/svelte-query';
import { libraryListRequest, type ContentFilterInput } from '#lib/queries/content/index.js';
import { prefetchLibraryList, isViewerScoped } from '#lib/queries/content/prefetchLibraryList.js';
import { libraryListQueryOptions } from '#lib/queries/content/useLibraryList.svelte.js';
import type { ContentResponse } from '#lib/queries/content/index.js';
import { graphqlRequest, graphqlRequestAnonymous } from '#lib/queries/client.js';
import { getAuthToken } from '#lib/auth/index.js';
import { parseGridParams } from '#lib/utils/gridUrlState.js';
import { savedLayoutFor } from '#lib/queries/content/libraryListQuery.js';
import { COLUMN_LAYOUTS_KEY } from '#lib/utils/columnLayouts.js';
import { makeClient, mountConsumers } from '../helpers/queryBudget';
import { listKey, timeListRequest } from '#lib/rum/libraryListTiming.js';
import { pushMeasurement } from '#lib/telemetry.js';

vi.mock('#lib/telemetry.js', () => ({ pushMeasurement: vi.fn() }));

// Spies over the real recorder: the flagged paths are asserted on, and the real code still runs.
vi.mock('#lib/rum/libraryListTiming.js', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/rum/libraryListTiming.js')>();
	return {
		...actual,
		beginLibraryLoad: vi.fn(actual.beginLibraryLoad),
		timeListRequest: vi.fn(actual.timeListRequest),
	};
});

const env = vi.hoisted(() => ({ demo: false, browser: true }));
const requestMock = vi.hoisted(() => vi.fn());

vi.mock('graphql-request', async (importOriginal) => {
	const actual = await importOriginal<typeof import('graphql-request')>();
	class FakeGraphQLClient {
		request(...args: unknown[]) {
			return requestMock(...args);
		}
	}
	return { ...actual, GraphQLClient: FakeGraphQLClient };
});
vi.mock('#lib/auth/index.js', () => ({
	DEMO_MODE: false,
	getAuthToken: vi.fn(async () => 'secret-token'),
}));
vi.mock('$app/env', () => ({
	get browser() {
		return env.browser;
	},
}));

const response: ContentResponse = {
	content: {
		items: [],
		pageInfo: { hasNextPage: true, endCursor: 'c10', hasPreviousPage: false, startCursor: null },
		totalCount: 0,
	},
} as unknown as ContentResponse;

const request = (qs: string) => libraryListRequest(parseGridParams(new URLSearchParams(qs)), null, null);

/** The options useLibraryList runs the list query with: same key, same variables, authenticated fetch. */
const consumerOptions = (req: ReturnType<typeof request>) => libraryListQueryOptions(req, client);

let client: QueryClient;

beforeEach(() => {
	client = makeClient();
	requestMock.mockReset();
	requestMock.mockResolvedValue(response);
	vi.mocked(getAuthToken).mockClear();
	env.demo = false;
	env.browser = true;
});

describe('key parity: the prefetched entry is the one ContentLibrary reads', () => {
	it.each([
		['default (Loaded, first load)', ''],
		['"All" mode with a sort', 'mode=all&sort=views.desc'],
		['"All" mode with a type filter', 'mode=all&f.type=movie'],
		['search text', 'q=matrix'],
		['"Loaded" mode', 'mode=loaded'],
	])('%s: the consumer key finds the prefetched data', async (_name, qs) => {
		const req = request(qs);
		await prefetchLibraryList(client, req);

		const consumerKey = request(qs).queryKey;
		expect(hashKey(consumerKey)).toBe(hashKey(req.queryKey));
		expect(client.getQueryData<ContentResponse>(consumerKey)).toEqual(response);
	});
});

describe('call budget', () => {
	it('prefetch then two mounts inside staleTime cost exactly one list request', async () => {
		const req = request('');
		await prefetchLibraryList(client, req);
		const stop = await mountConsumers(client, consumerOptions(req), 2);

		expect(requestMock).toHaveBeenCalledTimes(1);
		stop();
	});

	it('a mount that starts while the prefetch is in flight joins it (no second request)', async () => {
		const req = request('');
		let resolve!: (value: ContentResponse) => void;
		requestMock.mockImplementationOnce(() => new Promise<ContentResponse>((r) => (resolve = r)));

		const prefetching = prefetchLibraryList(client, req);
		const observer = new QueryObserver(client, consumerOptions(req));
		const unsubscribe = observer.subscribe(() => {});
		expect(requestMock).toHaveBeenCalledTimes(1);

		resolve(response);
		await prefetching;
		await vi.waitFor(() => expect(observer.getCurrentResult().data).toEqual(response));
		expect(requestMock).toHaveBeenCalledTimes(1);
		unsubscribe();
	});
});

describe('skips', () => {
	it('does nothing when the request is viewer-scoped (filter.minPerspectiveCount)', async () => {
		const req = request('');
		const scoped = {
			...req,
			variables: { ...req.variables, filter: { minPerspectiveCount: 2 } as unknown as ContentFilterInput },
		};

		expect(isViewerScoped(scoped)).toBe(true);
		await prefetchLibraryList(client, scoped);
		expect(requestMock).not.toHaveBeenCalled();
		expect(client.getQueryCache().getAll()).toHaveLength(0);
	});

	it('does nothing when the field set holds a viewer-scoped fragment', async () => {
		const scoped = { ...request(''), viewerScoped: true };

		expect(isViewerScoped(scoped)).toBe(true);
		await prefetchLibraryList(client, scoped);
		expect(requestMock).not.toHaveBeenCalled();
		expect(client.getQueryCache().getAll()).toHaveLength(0);
	});

	it('an ordinary Activity request is not viewer-scoped', () => {
		expect(isViewerScoped(request('mode=all&f.type=movie'))).toBe(false);
	});
});

describe('anonymous fetch', () => {
	it('the prefetch sends no Authorization header and never asks Clerk for a token', async () => {
		await prefetchLibraryList(client, request(''));

		const headers = requestMock.mock.calls[0][2] as Record<string, string>;
		expect(headers).not.toHaveProperty('Authorization');
		expect(getAuthToken).not.toHaveBeenCalled();
	});

	it('for contrast, the authenticated consumer path does send the token', async () => {
		await graphqlRequest(request('').query, {});

		const headers = requestMock.mock.calls[0][2] as Record<string, string>;
		expect(headers.Authorization).toBe('Bearer secret-token');
	});

	it('graphqlRequestAnonymous is exported for the prefetch path', async () => {
		await graphqlRequestAnonymous(request('').query, {});
		expect(getAuthToken).not.toHaveBeenCalled();
	});
});

describe('failed prefetch', () => {
	it('is swallowed, leaves no data, and the next mount refetches and succeeds', async () => {
		const req = request('');
		requestMock.mockRejectedValueOnce(new Error('network down'));

		await expect(prefetchLibraryList(client, req)).resolves.toBeUndefined();
		expect(client.getQueryData(req.queryKey)).toBeUndefined();
		expect(client.getQueryState(req.queryKey)?.status).toBe('error');

		const stop = await mountConsumers(client, consumerOptions(req), 1);
		expect(requestMock).toHaveBeenCalledTimes(2);
		expect(client.getQueryData<ContentResponse>(req.queryKey)).toEqual(response);
		expect(client.getQueryState(req.queryKey)?.status).toBe('success');
		stop();
	});
});

describe.each([
	['routes/content-library/+page.ts', () => import('../../src/routes/content-library/+page')],
	['routes/+page.ts (forwards to the Library)', () => import('../../src/routes/+page')],
])('route load (%s)', (_name, importRoute) => {
	it('prefetches the Library list for the URL state in a browser, outside demo mode', async () => {
		const { load } = await importRoute();
		const result = load({ url: new URL('http://localhost/?mode=all&f.type=movie') } as never);

		expect(result).toBeUndefined(); // not awaited: the page never waits on the prefetch
		expect(requestMock).toHaveBeenCalledTimes(1);
		const variables = requestMock.mock.calls[0][1] as Record<string, unknown>;
		expect(variables.first).toBe(10); // "All" mode sends the URL page size
	});

	it('selects the saved column layout’s fields, under the key the page reads', async () => {
		localStorage.setItem(COLUMN_LAYOUTS_KEY, JSON.stringify({ movie: { channel: true } }));
		try {
			const { load } = await importRoute();
			load({ url: new URL('http://localhost/?mode=all&f.type=movie') } as never);

			expect(requestMock.mock.calls[0][0]).toMatch(/fragment LibCol_channel /);
			const params = parseGridParams(new URLSearchParams('mode=all&f.type=movie'));
			const pageKey = libraryListRequest(params, null, savedLayoutFor(params)).queryKey;
			const { queryClient } = await import('#lib/queries/client.js');
			await vi.waitFor(() => expect(queryClient.getQueryData(pageKey)).toBeDefined());
		} finally {
			localStorage.clear();
		}
	});

	it('skips the prefetch in demo mode (no Clerk gate to overlap)', async () => {
		vi.resetModules();
		vi.doMock('#lib/auth/index.js', () => ({ DEMO_MODE: true, getAuthToken: vi.fn() }));
		const { load } = await importRoute();
		load({ url: new URL('http://localhost/') } as never);
		expect(requestMock).not.toHaveBeenCalled();
		vi.doUnmock('#lib/auth/index.js');
	});

	it('skips the prefetch when not in a browser (SSR)', async () => {
		env.browser = false;
		const { load } = await importRoute();
		load({ url: new URL('http://localhost/') } as never);
		expect(requestMock).not.toHaveBeenCalled();
	});
});

describe('timing wiring, flag off (the default build)', () => {
	it('the prefetch calls the request directly and never touches the recorder', async () => {
		const req = request('');
		await prefetchLibraryList(client, req);
		expect(requestMock).toHaveBeenCalledTimes(1);
		expect(timeListRequest).not.toHaveBeenCalled();
	});

	it('the route load begins no timing record', async () => {
		const { load } = await import('../../src/routes/content-library/+page');
		const timing = await import('#lib/rum/libraryListTiming.js');
		load({ url: new URL('http://localhost/?mode=all') } as never);
		expect(timing.beginLibraryLoad).not.toHaveBeenCalled();
	});
});

// Reset the route-level state and the begin spy through the same module instance the routes use.
const resetRouteState = async () => {
	const state = await import('#lib/rum/libraryListLoadState.js');
	const timing = await import('#lib/rum/libraryListTiming.js');
	state.setLibraryListMounted(false);
	state.takeLibraryLoadCarry();
	state.takeLandingBegan();
	vi.mocked(timing.beginLibraryLoad).mockClear();
};

describe('timing wiring, flag on', () => {
	beforeEach(async () => {
		vi.stubGlobal('__RUM_TIMING_LIBRARY_LIST__', true);
		vi.mocked(timeListRequest).mockClear();
		await resetRouteState();
	});
	afterEach(async () => {
		vi.unstubAllGlobals();
		await resetRouteState();
	});

	it('the landing hop carries its record: the Library load after it begins nothing', async () => {
		const landing = await import('../../src/routes/+page');
		const library = await import('../../src/routes/content-library/+page');
		const timing = await import('#lib/rum/libraryListTiming.js');
		const state = await import('#lib/rum/libraryListLoadState.js');
		const begin = vi.mocked(timing.beginLibraryLoad);

		landing.load({ url: new URL('http://localhost/?mode=loaded') } as never);
		expect(begin).toHaveBeenCalledTimes(1); // the landing page's record
		if (state.takeLandingBegan()) state.carryLibraryLoadToLibrary(); // the landing page's hop, as in +page.svelte
		library.load({ url: new URL('http://localhost/content-library?mode=loaded') } as never);
		expect(begin).toHaveBeenCalledTimes(1); // the Library continues that record
	});

	it('the header logo path (Library, then /, then Library) begins a record on the Library load', async () => {
		const landing = await import('../../src/routes/+page');
		const library = await import('../../src/routes/content-library/+page');
		const timing = await import('#lib/rum/libraryListTiming.js');
		const state = await import('#lib/rum/libraryListLoadState.js');
		const begin = vi.mocked(timing.beginLibraryLoad);

		state.setLibraryListMounted(true); // the user is on the Library
		landing.load({ url: new URL('http://localhost/?mode=loaded') } as never); // the logo links to /, which skips its begin
		if (state.takeLandingBegan()) state.carryLibraryLoadToLibrary(); // the landing page's hop: no record began, so no carry
		state.setLibraryListMounted(false); // the Library unmounts when / renders
		begin.mockClear();
		library.load({ url: new URL('http://localhost/content-library?mode=loaded') } as never);
		expect(begin).toHaveBeenCalledTimes(1); // the Library's load starts a record, so the logo path still reports
	});

	it('a Library load with no carry still begins a record', async () => {
		const library = await import('../../src/routes/content-library/+page');
		const timing = await import('#lib/rum/libraryListTiming.js');
		library.load({ url: new URL('http://localhost/content-library?mode=loaded') } as never);
		expect(timing.beginLibraryLoad).toHaveBeenCalledTimes(1);
	});

	it('the carry is consumed once: the next Library visit begins its own record', async () => {
		const landing = await import('../../src/routes/+page');
		const library = await import('../../src/routes/content-library/+page');
		const timing = await import('#lib/rum/libraryListTiming.js');
		const state = await import('#lib/rum/libraryListLoadState.js');
		const begin = vi.mocked(timing.beginLibraryLoad);
		const visit = () => library.load({ url: new URL('http://localhost/content-library?mode=loaded') } as never);

		landing.load({ url: new URL('http://localhost/?mode=loaded') } as never);
		if (state.takeLandingBegan()) state.carryLibraryLoadToLibrary();
		visit(); // consumes the carry
		expect(begin).toHaveBeenCalledTimes(1);
		visit(); // no carry left
		expect(begin).toHaveBeenCalledTimes(2);
	});

	it('a stale carry from an interrupted hop does not suppress the next landing record', async () => {
		const landing = await import('../../src/routes/+page');
		const library = await import('../../src/routes/content-library/+page');
		const timing = await import('#lib/rum/libraryListTiming.js');
		const state = await import('#lib/rum/libraryListLoadState.js');
		const begin = vi.mocked(timing.beginLibraryLoad);

		state.carryLibraryLoadToLibrary(); // a hop that never reached the Library
		landing.load({ url: new URL('http://localhost/?mode=loaded') } as never);
		expect(begin).toHaveBeenCalledTimes(1);
		library.load({ url: new URL('http://localhost/content-library?mode=loaded') } as never);
		expect(begin).toHaveBeenCalledTimes(2); // the stale carry was cleared, so this is a fresh record
	});

	it('the landing load sets the began flag only when it begins a record', async () => {
		const landing = await import('../../src/routes/+page');
		const state = await import('#lib/rum/libraryListLoadState.js');

		landing.load({ url: new URL('http://localhost/?mode=loaded') } as never);
		expect(state.takeLandingBegan()).toBe(true);

		state.setLibraryListMounted(true); // the list is mounted, so this load skips its begin
		landing.load({ url: new URL('http://localhost/?mode=loaded') } as never);
		expect(state.takeLandingBegan()).toBe(false);
	});

	it('a landing load that skips its begin clears a stale began flag', async () => {
		const landing = await import('../../src/routes/+page');
		const state = await import('#lib/rum/libraryListLoadState.js');

		state.setLandingBegan(true); // left by an earlier landing that never hopped
		state.setLibraryListMounted(true);
		landing.load({ url: new URL('http://localhost/?mode=loaded') } as never);
		expect(state.takeLandingBegan()).toBe(false);
	});

	it('the in-page rerun guard still holds: no begin while the list is mounted', async () => {
		const library = await import('../../src/routes/content-library/+page');
		const timing = await import('#lib/rum/libraryListTiming.js');
		const state = await import('#lib/rum/libraryListLoadState.js');
		const begin = vi.mocked(timing.beginLibraryLoad);

		state.setLibraryListMounted(true);
		library.load({ url: new URL('http://localhost/content-library?mode=all&page=2') } as never);
		expect(begin).not.toHaveBeenCalled();
	});

	it('the prefetch times its request as source prefetch under the list key', async () => {
		const req = request('mode=all');
		await prefetchLibraryList(client, req);
		expect(timeListRequest).toHaveBeenCalledWith(
			listKey(req.queryKey),
			'prefetch',
			expect.any(Function),
			expect.any(Function),
		);
		expect(requestMock).toHaveBeenCalledTimes(1);
	});

	it('keeps a timed prefetch joinable and fills the cache after the last observer leaves', async () => {
		const timing = await import('#lib/rum/libraryListTiming.js');
		const req = request('mode=all');
		const pending = Promise.withResolvers<ContentResponse>();
		requestMock.mockReturnValueOnce(pending.promise);
		vi.mocked(pushMeasurement).mockClear();

		timing.beginLibraryLoad(performance.now());
		const prefetch = prefetchLibraryList(client, req);
		const unsubscribe = new QueryObserver(client, consumerOptions(req)).subscribe(() => {});
		unsubscribe();

		timing.beginLibraryLoad(performance.now());
		pending.resolve(response);
		await prefetch;
		expect(client.getQueryData(req.queryKey)).toEqual(response);
		expect(requestMock).toHaveBeenCalledTimes(1);
		timing.reportLibraryDrawn({ key: listKey(req.queryKey), view: 'grid', rows: 1 });
		expect(pushMeasurement).toHaveBeenCalledExactlyOnceWith(
			'library_list_timing',
			expect.objectContaining({ request_ms: expect.any(Number) }),
			{ source: 'prefetch', cache: 'miss', view: 'grid' },
		);
	});

	it('keeps a timed component fetch running and fills the cache after the last observer leaves', async () => {
		const timing = await import('#lib/rum/libraryListTiming.js');
		const req = request('mode=all');
		const pending = Promise.withResolvers<ContentResponse>();
		requestMock.mockReturnValueOnce(pending.promise);

		timing.beginLibraryLoad(performance.now());
		const unsubscribe = new QueryObserver(client, consumerOptions(req)).subscribe(() => {});
		await vi.waitFor(() => expect(requestMock).toHaveBeenCalledTimes(1));
		unsubscribe(); // the Library unmounts while the request is in flight
		pending.resolve(response);

		// Timing the request must not change what a flag-off build does with its response.
		await vi.waitFor(() => expect(client.getQueryData(req.queryKey)).toEqual(response));
		expect(requestMock).toHaveBeenCalledTimes(1);
	});

	it('adopts the replacement query even when a canceled prefetch settles late', async () => {
		const timing = await import('#lib/rum/libraryListTiming.js');
		const req = request('mode=all');
		const key = listKey(req.queryKey);
		const canceled = Promise.withResolvers<ContentResponse>();
		const replacement = Promise.withResolvers<ContentResponse>();
		requestMock.mockReturnValueOnce(canceled.promise).mockReturnValueOnce(replacement.promise);
		vi.mocked(pushMeasurement).mockClear();

		timing.beginLibraryLoad(performance.now());
		const prefetch = prefetchLibraryList(client, req);
		const canceledExecution = vi.mocked(timeListRequest).mock.results[0].value;
		await client.cancelQueries({ queryKey: req.queryKey, exact: true });
		await prefetch;

		timing.beginLibraryLoad(performance.now());
		const fetching = client.fetchQuery(consumerOptions(req));
		await vi.waitFor(() => expect(requestMock).toHaveBeenCalledTimes(2));
		canceled.resolve(response);
		await canceledExecution;

		timing.beginLibraryLoad(performance.now());
		replacement.resolve(response);
		await fetching;
		timing.reportLibraryDrawn({ key, view: 'grid', rows: 1 });
		expect(pushMeasurement).toHaveBeenCalledExactlyOnceWith(
			'library_list_timing',
			expect.objectContaining({ request_ms: expect.any(Number) }),
			{ source: 'component', cache: 'miss', view: 'grid' },
		);
	});

	it.each([
		['routes/content-library/+page.ts', () => import('../../src/routes/content-library/+page')],
		['routes/+page.ts', () => import('../../src/routes/+page')],
	])('%s begins one record per page load, not per URL change while the list is mounted', async (_name, importRoute) => {
		const { load } = await importRoute();
		const timing = await import('#lib/rum/libraryListTiming.js');
		const mounted = await import('#lib/rum/libraryListLoadState.js');
		const begin = vi.mocked(timing.beginLibraryLoad);
		const run = (qs: string) => load({ url: new URL(`http://localhost/?${qs}`) } as never);

		run('mode=loaded');
		expect(begin).toHaveBeenCalledTimes(1);

		mounted.setLibraryListMounted(true); // the list mounts after the first load
		run('mode=all&page=2');
		// A filter, sort or page change reruns the load while the list is mounted.
		run('mode=all&sort=views.desc');
		expect(begin).toHaveBeenCalledTimes(1);

		mounted.setLibraryListMounted(false); // the list unmounts; the next visit is a new page load
		run('mode=loaded');
		expect(begin).toHaveBeenCalledTimes(2);
	});
});
