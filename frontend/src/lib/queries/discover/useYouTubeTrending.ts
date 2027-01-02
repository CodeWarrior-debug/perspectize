import { createQuery, useQueryClient } from '@tanstack/svelte-query';
import { fetchYouTubeTrending, youtubeKeys, type TrendingPage } from '#lib/services/youtubeApi.js';

/**
 * YouTube trending videos for the Discover page: the first page is cached (`youtubeKeys.trending`).
 * `enabled` is a getter, so the query only runs while the YouTube source is selected.
 *
 * `fetchNextPage` loads one page behind "Load More". It goes straight to the service and is not
 * cached: the caller keeps the accumulated pages. `refetch` re-runs the cached first page.
 */
export function useYouTubeTrending(enabled: () => boolean) {
	const queryClient = useQueryClient();

	const query = createQuery(() => ({
		queryKey: youtubeKeys.trending(),
		queryFn: () => fetchYouTubeTrending(),
		staleTime: 60 * 60 * 1000,
		gcTime: 24 * 60 * 60 * 1000,
		enabled: enabled(),
	}));

	function fetchNextPage(pageToken: string): Promise<TrendingPage> {
		return fetchYouTubeTrending('US', pageToken);
	}

	function refetch() {
		return queryClient.refetchQueries({ queryKey: youtubeKeys.trending() });
	}

	return { query, fetchNextPage, refetch };
}
