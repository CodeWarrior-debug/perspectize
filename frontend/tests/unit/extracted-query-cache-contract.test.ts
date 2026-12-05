/**
 * Cache contract for the query hooks that moved out of components (architecture rule F1/F2: a
 * component no longer calls createQuery or the transport itself). The hooks keep the keys,
 * enabled conditions and stale times they had in the component, and these tests pin that:
 *
 *  1. Key hygiene: each variable the hook sends changes the key, and equal inputs hash equal.
 *  2. De-duplication: three consumers of one key cost one network call.
 *  3. Freshness: a consumer mounting inside staleTime costs zero calls (where a staleTime is set).
 *  4. Disabled: the hook passes its enabled condition through.
 *  5. Imperative page loads (fetchPage) go through the same cache entries.
 *
 * Each hook runs its real queryFn; only the transport and the service fetchers are stubbed, so a
 * call count is a count of real requests.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { hashKey, type QueryClient } from '@tanstack/svelte-query';
import { makeClient, mountConsumers } from '../helpers/queryBudget';
import { graphqlRequest, graphqlClient } from '#lib/queries/client.js';
import { useContentPerspectives } from '#lib/queries/perspectives/useContentPerspectives.js';
import { useContentBanner } from '#lib/queries/content/useContentBanner.js';
import { useComparePicker } from '#lib/queries/content/useComparePicker.js';
import { useOnboardingCoachLibrary } from '#lib/queries/content/useOnboardingCoachLibrary.js';
import { usePassageText } from '#lib/queries/bible/usePassageText.js';
import { usePassageInterlinear } from '#lib/queries/bible/usePassageInterlinear.js';
import { useWikidataSearch } from '#lib/queries/categories/useWikidataSearch.js';
import { useUserList } from '#lib/queries/users/useUserList.js';
import { useThreadDetail } from '#lib/queries/messaging/useThreadDetail.js';
import { useBookSearch } from '#lib/queries/discover/useBookSearch.js';
import { useBookTrending } from '#lib/queries/discover/useBookTrending.js';
import { useBookIsbnLookup } from '#lib/queries/discover/useBookIsbnLookup.js';
import { useMovieSearch } from '#lib/queries/discover/useMovieSearch.js';
import { useMovieTrending } from '#lib/queries/discover/useMovieTrending.js';
import { useYouTubeTrending } from '#lib/queries/discover/useYouTubeTrending.js';
import { useDiscoverLibrary } from '#lib/queries/discover/useDiscoverLibrary.js';
import {
	BOOK_SEARCH_STALE_TIME,
	BOOK_TRENDING_STALE_TIME,
	fetchTrendingBooks,
	lookupBookByIsbn,
	openLibraryKeys,
	searchBooks,
} from '#lib/services/openLibraryApi.js';
import {
	MOVIE_SEARCH_STALE_TIME,
	MOVIE_TRENDING_STALE_TIME,
	fetchTrendingMovies,
	searchMovies,
} from '#lib/services/tmdbApi.js';
import { fetchYouTubeTrending, youtubeKeys } from '#lib/services/youtubeApi.js';

let client: QueryClient;

vi.mock('@tanstack/svelte-query', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@tanstack/svelte-query')>();
	return {
		...actual,
		// The hooks return the options they would pass to createQuery, so a test can read the key and
		// queryFn the real hook builds.
		createQuery: vi.fn((optionsFn: () => any) => optionsFn()),
		useQueryClient: () => client,
	};
});

vi.mock('#lib/queries/client.js', () => ({
	// A defined response: a query whose data is undefined errors, and an errored query refetches on mount.
	graphqlRequest: vi.fn(async () => ({ messageThread: { id: 't' } })),
	graphqlClient: { request: vi.fn(async () => ({})) },
}));

vi.mock('#lib/services/openLibraryApi.js', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/services/openLibraryApi.js')>();
	return {
		...actual,
		searchBooks: vi.fn(async () => ({ items: [], page: 1, totalPages: 1 })),
		fetchTrendingBooks: vi.fn(async () => ({ items: [], page: 1, totalPages: 1 })),
		lookupBookByIsbn: vi.fn(async () => null),
	};
});

vi.mock('#lib/services/tmdbApi.js', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/services/tmdbApi.js')>();
	return {
		...actual,
		searchMovies: vi.fn(async () => ({ items: [], page: 1, totalPages: 1 })),
		fetchTrendingMovies: vi.fn(async () => ({ items: [], page: 1, totalPages: 1 })),
	};
});

vi.mock('#lib/services/youtubeApi.js', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/services/youtubeApi.js')>();
	return {
		...actual,
		fetchYouTubeTrending: vi.fn(async () => ({ items: [], nextPageToken: undefined })),
	};
});

beforeEach(() => {
	client = makeClient();
	vi.clearAllMocks();
});

type Options = {
	queryKey: readonly unknown[];
	queryFn: () => Promise<unknown>;
	staleTime?: number;
	enabled?: boolean;
};

interface Case {
	name: string;
	/** Returns the query options the hook builds for one argument. */
	make: (arg?: any) => Options;
	/** Two arguments that must produce different keys (omit for a hook with one fixed key). */
	a?: any;
	b?: any;
	/** Number of real network calls the hook's queryFn makes. */
	calls: () => number;
	/** The staleTime the hook sets on purpose (omit when the hook uses the default). */
	staleTime?: number;
	/** An argument that disables the query. */
	disabledArg?: any;
}

const graphqlCalls = () => vi.mocked(graphqlRequest).mock.calls.length;
const wikidataCalls = () => vi.mocked(graphqlClient.request).mock.calls.length;

const cases: Case[] = [
	{
		name: 'useContentPerspectives',
		make: (id: string) => useContentPerspectives(() => id) as unknown as Options,
		a: '3',
		b: '4',
		calls: graphqlCalls,
	},
	{
		name: 'useContentBanner',
		make: (id: string) => useContentBanner(() => id) as unknown as Options,
		a: '3',
		b: '4',
		calls: graphqlCalls,
	},
	{
		name: 'useComparePicker',
		make: (term: string) => useComparePicker(() => term) as unknown as Options,
		a: 'alpha',
		b: 'beta',
		calls: graphqlCalls,
		staleTime: 30_000,
	},
	{
		name: 'useOnboardingCoachLibrary',
		make: (p: { userId: number; enabled: boolean }) => useOnboardingCoachLibrary(() => p) as unknown as Options,
		a: { userId: 1, enabled: true },
		b: { userId: 2, enabled: true },
		calls: graphqlCalls,
		staleTime: 30_000,
		disabledArg: { userId: 1, enabled: false },
	},
	{
		name: 'usePassageText',
		make: (p: { startVerseId: number; endVerseId: number; enabled: boolean }) =>
			usePassageText(() => p) as unknown as Options,
		a: { startVerseId: 1, endVerseId: 3, enabled: true },
		b: { startVerseId: 1, endVerseId: 4, enabled: true },
		calls: graphqlCalls,
		staleTime: Infinity,
		disabledArg: { startVerseId: 1, endVerseId: 3, enabled: false },
	},
	{
		name: 'usePassageInterlinear',
		make: (p: { startVerseId: number; endVerseId: number }) => usePassageInterlinear(() => p) as unknown as Options,
		a: { startVerseId: 1, endVerseId: 3 },
		b: { startVerseId: 1, endVerseId: 4 },
		calls: graphqlCalls,
		staleTime: Infinity,
	},
	{
		name: 'useWikidataSearch',
		make: (term: string) => useWikidataSearch(() => term) as unknown as Options,
		a: 'paris',
		b: 'lyon',
		calls: wikidataCalls,
		staleTime: 5 * 60 * 1000,
		disabledArg: 'a',
	},
	{
		name: 'useUserList',
		make: () => useUserList() as unknown as Options,
		calls: graphqlCalls,
		staleTime: 5 * 60 * 1000,
	},
	{
		name: 'useThreadDetail',
		make: (id: string) => useThreadDetail(() => id) as unknown as Options,
		a: 'm1',
		b: 'm2',
		calls: graphqlCalls,
		staleTime: 30_000,
	},
	{
		name: 'useBookSearch',
		make: (term: string) =>
			useBookSearch(
				() => term,
				() => true,
			).query as unknown as Options,
		a: 'dune',
		b: 'emma',
		calls: () => vi.mocked(searchBooks).mock.calls.length,
		staleTime: BOOK_SEARCH_STALE_TIME,
	},
	{
		name: 'useBookTrending',
		make: (win: 'DAY' | 'WEEK') => useBookTrending(() => win).query as unknown as Options,
		a: 'DAY',
		b: 'WEEK',
		calls: () => vi.mocked(fetchTrendingBooks).mock.calls.length,
		staleTime: BOOK_TRENDING_STALE_TIME,
	},
	{
		name: 'useBookIsbnLookup',
		make: (n: string) =>
			useBookIsbnLookup(
				() => n,
				() => true,
			) as unknown as Options,
		a: '9780306406157',
		b: '9780140449136',
		calls: () => vi.mocked(lookupBookByIsbn).mock.calls.length,
		staleTime: BOOK_SEARCH_STALE_TIME,
	},
	{
		name: 'useMovieSearch',
		make: (term: string) =>
			useMovieSearch(
				() => term,
				() => true,
			).query as unknown as Options,
		a: 'heat',
		b: 'alien',
		calls: () => vi.mocked(searchMovies).mock.calls.length,
		staleTime: MOVIE_SEARCH_STALE_TIME,
	},
	{
		name: 'useMovieTrending',
		make: (win: 'DAY' | 'WEEK') => useMovieTrending(() => win).query as unknown as Options,
		a: 'DAY',
		b: 'WEEK',
		calls: () => vi.mocked(fetchTrendingMovies).mock.calls.length,
		staleTime: MOVIE_TRENDING_STALE_TIME,
	},
	{
		name: 'useYouTubeTrending',
		make: (enabled: boolean) => useYouTubeTrending(() => enabled).query as unknown as Options,
		a: true,
		calls: () => vi.mocked(fetchYouTubeTrending).mock.calls.length,
		staleTime: 60 * 60 * 1000,
		disabledArg: false,
	},
	{
		name: 'useDiscoverLibrary',
		make: () => useDiscoverLibrary() as unknown as Options,
		calls: graphqlCalls,
	},
];

describe.each(cases)('$name cache contract', (c) => {
	it('the key changes with each variable and hashes equal for equal inputs', () => {
		if (c.b === undefined) {
			expect(hashKey(c.make(c.a).queryKey)).toBe(hashKey(c.make(c.a).queryKey));
			return;
		}
		expect(hashKey(c.make(c.a).queryKey)).not.toBe(hashKey(c.make(c.b).queryKey));
		expect(hashKey(c.make(c.a).queryKey)).toBe(hashKey(c.make(c.a).queryKey));
	});

	it('three consumers of one key cost one network call', async () => {
		const options = c.make(c.a);
		const stop = await mountConsumers(
			client,
			{ queryKey: options.queryKey, queryFn: options.queryFn, staleTime: options.staleTime ?? 0 },
			3,
		);
		expect(c.calls()).toBe(1);
		stop();
	});

	it.runIf(c.staleTime !== undefined && c.staleTime > 0)(
		'a consumer mounting inside staleTime costs no extra call',
		async () => {
			const options = c.make(c.a);
			const observer = { queryKey: options.queryKey, queryFn: options.queryFn, staleTime: c.staleTime };
			(await mountConsumers(client, observer, 1))();
			(await mountConsumers(client, observer, 1))();
			expect(c.calls()).toBe(1);
		},
	);

	it.runIf(c.disabledArg !== undefined)('passes its enabled condition through', () => {
		expect(c.make(c.disabledArg).enabled).toBe(false);
	});

	it('the staleTime is the one the component used before the move', () => {
		expect(c.make(c.a).staleTime).toBe(c.staleTime);
	});
});

describe('enabled is a getter the caller controls', () => {
	it('useBookSearch is disabled when the caller says so', () => {
		const { query } = useBookSearch(
			() => 'dune',
			() => false,
		);
		expect((query as unknown as Options).enabled).toBe(false);
	});

	it('useBookIsbnLookup is disabled until the number is valid', () => {
		const options = useBookIsbnLookup(
			() => '978',
			() => false,
		) as unknown as Options;
		expect(options.enabled).toBe(false);
	});

	it('useMovieSearch is disabled when the caller says so', () => {
		const { query } = useMovieSearch(
			() => 'heat',
			() => false,
		);
		expect((query as unknown as Options).enabled).toBe(false);
	});
});

describe('imperative page loads share the cache entries of the first page', () => {
	it('useBookSearch.fetchPage fetches a page once', async () => {
		const { fetchPage } = useBookSearch(
			() => 'dune',
			() => true,
		);
		await fetchPage('dune', 2);
		await fetchPage('dune', 2);
		expect(vi.mocked(searchBooks).mock.calls.length).toBe(1);
		expect(client.getQueryData(openLibraryKeys.search('dune', 2))).toBeDefined();
	});

	it('useBookTrending.fetchPage fetches a page once', async () => {
		const { fetchPage } = useBookTrending(() => 'WEEK');
		await fetchPage('WEEK', 2);
		await fetchPage('WEEK', 2);
		expect(vi.mocked(fetchTrendingBooks).mock.calls.length).toBe(1);
	});

	it('useMovieSearch.fetchPage fetches a page once', async () => {
		const { fetchPage } = useMovieSearch(
			() => 'heat',
			() => true,
		);
		await fetchPage('heat', 2);
		await fetchPage('heat', 2);
		expect(vi.mocked(searchMovies).mock.calls.length).toBe(1);
	});

	it('useMovieTrending.fetchPage fetches a page once', async () => {
		const { fetchPage } = useMovieTrending(() => 'DAY');
		await fetchPage('DAY', 2);
		await fetchPage('DAY', 2);
		expect(vi.mocked(fetchTrendingMovies).mock.calls.length).toBe(1);
	});
});

describe('YouTube trending first page', () => {
	it('uses the youtube trending key, so refetch targets the cached first page', () => {
		const { query } = useYouTubeTrending(() => true);
		expect((query as unknown as Options).queryKey).toEqual(youtubeKeys.trending());
	});
});
