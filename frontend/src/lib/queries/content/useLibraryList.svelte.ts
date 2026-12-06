import {
	createQuery,
	keepPreviousData,
	useQueryClient,
	type QueryClient,
	type QueryFunctionContext,
} from '@tanstack/svelte-query';
import { untrack } from 'svelte';
import { graphqlRequest } from '../client';
import { largerCachedEntry, listArgumentsHash } from '../fieldSelection/index.js';
import { useUsernames } from '../users/useUsernames.svelte';
import type { ContentItem, ContentResponse } from './index';
import { LIBRARY_LIST_STALE_TIME_MS, cursorsAfterPage, libraryListRequest } from './libraryList';
import { savedLayoutFor } from './libraryListQuery';
import type { GridParams } from '#lib/utils/gridUrlState.js';
import { createRowOrderMemory } from '#lib/utils/rowOrder.js';
import { listKey, timeListRequest } from '#lib/rum/libraryListTiming.js';

type LibraryListRequest = ReturnType<typeof libraryListRequest>;

/**
 * The options the Library list query runs with. The route prefetch (prefetchLibraryList) fills the
 * same key, so a first mount reads its data instead of fetching again.
 *
 * A key with no data yet starts from a cached entry of the same list with a larger field set, when
 * there is one (columns removed): its rows already carry every field this query selects, so no
 * fetch runs until that data goes stale.
 */
export function libraryListQueryOptions(request: LibraryListRequest, client: QueryClient) {
	return {
		queryKey: request.queryKey,
		queryFn: (context: QueryFunctionContext) => {
			const run = () => graphqlRequest<ContentResponse>(request.query, request.variables);
			return __RUM_TIMING_LIBRARY_LIST__
				? timeListRequest(listKey(request.queryKey), 'component', run, context.signal)
				: run();
		},
		initialData: () => largerCachedEntry<ContentResponse>(client, request.queryKey)?.data,
		initialDataUpdatedAt: () => largerCachedEntry<ContentResponse>(client, request.queryKey)?.updatedAt,
		placeholderData: keepPreviousData,
		staleTime: LIBRARY_LIST_STALE_TIME_MS,
	};
}

/**
 * The Library's content list for the current grid params: one page from the server in "All" mode
 * (cursor-paginated), or the loaded set in "Loaded" mode.
 *
 * Owns the cursor stack. Pages are 1-indexed, so `cursors[0]` is null for page 1 and
 * `cursors[n - 1]` is the cursor that fetches page n. Call `resetCursors()` whenever a change
 * sends the list back to page 1 (sort, filter, mode, page size). A column layout change keeps the
 * page and its cursor; only the field set (and so the key) changes.
 *
 * `layoutVersion` must change whenever the view's saved column layout is saved or cleared, so the
 * list re-reads it and selects the chosen columns' fields.
 *
 * Call during component init (it creates a query and an effect).
 */
export function useLibraryList(params: () => GridParams, layoutVersion: () => number) {
	const client = useQueryClient();
	let cursors = $state<(string | null)[]>([null]);
	const currentCursor = $derived(cursors[params().page - 1] ?? null);
	const layout = $derived.by(() => {
		layoutVersion();
		return savedLayoutFor(params());
	});

	// Key, query text and variables come from one builder (libraryList.ts), so the cache key cannot
	// drift from the request. Captured in the options getter so queryFn sends the query and
	// variables its key was built from.
	const request = $derived(libraryListRequest(params(), currentCursor, layout));
	const query = createQuery(() => libraryListQueryOptions(request, client));

	// Advance the cursor stack from the loaded page, not from inside queryFn: a cache hit (the route
	// prefetch, or a remount inside staleTime) never runs queryFn, so Next would stall on page 1.
	// Placeholder data (keepPreviousData: the previous page while this one loads) is skipped.
	$effect(() => {
		const data = query.data;
		const placeholder = query.isPlaceholderData;
		const { mode, page } = params();
		if (!data || placeholder || mode !== 'all') return;
		const pageInfo = data.content.pageInfo;
		untrack(() => {
			cursors = cursorsAfterPage(cursors, page, pageInfo);
		});
	});

	const usernames = useUsernames();
	// The default server order (updatedAt desc) can put an edited row first on a refetch, so the row
	// jumps out of view. Keep rows where they were while the list stays the same: the same query key
	// apart from its field set, so showing or hiding a column keeps the order too.
	const rowOrder = createRowOrderMemory();
	const rows = $derived(
		rowOrder.apply(
			listArgumentsHash(request.queryKey),
			(query.data?.content.items ?? []).map((item): ContentItem => ({
				...item,
				addedByUsername: usernames.byId.get(item.addedByUserID) ?? null,
			})),
			query.isPlaceholderData,
		),
	);

	return {
		get rows() {
			return rows;
		},
		get totalCount() {
			return query.data?.content.totalCount ?? 0;
		},
		/** The first load, or another page loading behind the previous one (placeholder data). */
		get loading() {
			return query.isPending || query.isPlaceholderData;
		},
		get isPending() {
			return query.isPending;
		},
		get isError() {
			return query.isError;
		},
		/** The string key of this list's query, for the timing report (matches the prefetch's key). */
		get timingKey() {
			return __RUM_TIMING_LIBRARY_LIST__ ? listKey(request.queryKey) : '';
		},
		refetch() {
			return query.refetch();
		},
		resetCursors() {
			cursors = [null];
		},
	};
}
