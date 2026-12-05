import { createQuery, useQueryClient } from '@tanstack/svelte-query';
import {
	BOOK_TRENDING_STALE_TIME,
	fetchTrendingBooks,
	openLibraryKeys,
	type BookSearchPage,
} from '#lib/services/openLibraryApi.js';
import type { TrendingWindow } from '#lib/services/tmdbApi.js';

/**
 * Trending books for the Discover page, one query per time window. `window` is a getter so the key
 * follows the toggle. `fetchPage` loads the pages behind "Load More" through the same cache entries.
 */
export function useBookTrending(window: () => TrendingWindow) {
	const queryClient = useQueryClient();

	const query = createQuery(() => {
		const win = window();
		return {
			queryKey: openLibraryKeys.trending(win, 1),
			queryFn: () => fetchTrendingBooks(win, 1),
			staleTime: BOOK_TRENDING_STALE_TIME,
		};
	});

	function fetchPage(win: TrendingWindow, page: number): Promise<BookSearchPage> {
		return queryClient.fetchQuery({
			queryKey: openLibraryKeys.trending(win, page),
			queryFn: () => fetchTrendingBooks(win, page),
			staleTime: BOOK_TRENDING_STALE_TIME,
		});
	}

	return { query, fetchPage };
}
