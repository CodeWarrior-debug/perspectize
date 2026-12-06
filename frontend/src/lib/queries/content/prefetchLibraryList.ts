import type { QueryClient } from '@tanstack/svelte-query';
import { graphqlRequestAnonymous } from '#lib/queries/client.js';
import { listKey, timeListRequest } from '#lib/rum/libraryListTiming.js';
import type { ContentResponse } from './index';
import { LIBRARY_LIST_STALE_TIME_MS, type libraryListRequest } from './libraryList';

type LibraryListRequest = ReturnType<typeof libraryListRequest>;

/**
 * Start the Activity list at route load, before Clerk is ready, under the SAME key ContentLibrary
 * reads, so the table mounts onto cached data.
 *
 * The caller builds the request from the same saved column layout the page reads (savedLayoutFor),
 * so the prefetch selects the same field set and fills the same key.
 *
 * Anonymous on purpose: the list's result depends on the viewer only through
 * filter.minPerspectiveCount (ComparePicker sets it; the URL never does) and through a field set
 * that holds a viewer-scoped fragment (none of the Library's columns does today). Without either,
 * the signed-out and signed-in lists are identical. A request with either is skipped.
 *
 * Never rejects. prefetchQuery stores a failure as an error state with no data, so a later
 * ContentLibrary mount refetches it (see tests). Only a mount that joins the prefetch while it is
 * still in flight shares its outcome.
 */
export function prefetchLibraryList(client: QueryClient, request: LibraryListRequest): Promise<void> {
	if (isViewerScoped(request)) return Promise.resolve();
	return client.prefetchQuery({
		queryKey: request.queryKey,
		queryFn: () => {
			const run = () => graphqlRequestAnonymous<ContentResponse>(request.query, request.variables);
			if (!__RUM_TIMING_LIBRARY_LIST__) return run();
			// Reading the query function's signal would cancel the prefetch when its last observer
			// leaves. Track whether this fetch is still joinable without changing that behavior.
			const cache = client.getQueryCache();
			const query = cache.find({ queryKey: request.queryKey, exact: true });
			const execution = query?.promise;
			return timeListRequest(
				listKey(request.queryKey),
				'prefetch',
				run,
				() =>
					query !== undefined &&
					execution !== undefined &&
					query.promise === execution &&
					query.state.fetchStatus !== 'idle' &&
					cache.get(query.queryHash) === query,
			);
		},
		staleTime: LIBRARY_LIST_STALE_TIME_MS,
	});
}

/** True when the request's result depends on who is asking (so an anonymous prefetch would be wrong). */
export function isViewerScoped(request: LibraryListRequest): boolean {
	if (request.viewerScoped) return true;
	return request.variables.filter !== undefined && 'minPerspectiveCount' in request.variables.filter;
}
