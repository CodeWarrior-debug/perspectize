import { createQuery, useQueryClient } from '@tanstack/svelte-query';
import {
	MOVIE_TRENDING_STALE_TIME,
	fetchTrendingMovies,
	tmdbKeys,
	type MovieSearchPage,
	type TrendingWindow,
} from '#lib/services/tmdbApi.js';

/**
 * TMDB trending movies for the Discover page, one query per time window. `window` is a getter so
 * the key follows the toggle. `fetchPage` loads the pages behind "Load More" through the same cache
 * entries.
 */
export function useMovieTrending(window: () => TrendingWindow) {
	const queryClient = useQueryClient();

	const query = createQuery(() => {
		const win = window();
		return {
			queryKey: tmdbKeys.trending(win, 1),
			queryFn: () => fetchTrendingMovies(win, 1),
			staleTime: MOVIE_TRENDING_STALE_TIME,
		};
	});

	function fetchPage(win: TrendingWindow, page: number): Promise<MovieSearchPage> {
		return queryClient.fetchQuery({
			queryKey: tmdbKeys.trending(win, page),
			queryFn: () => fetchTrendingMovies(win, page),
			staleTime: MOVIE_TRENDING_STALE_TIME,
		});
	}

	return { query, fetchPage };
}
