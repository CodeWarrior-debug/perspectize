import { createQuery, useQueryClient } from '@tanstack/svelte-query';
import { MOVIE_SEARCH_STALE_TIME, searchMovies, tmdbKeys, type MovieSearchPage } from '#lib/services/tmdbApi.js';

/**
 * TMDB movie search for the Discover page. `term` and `enabled` are getters: the debounced term
 * drives the key, and `enabled` keeps short input and pasted links away from TMDB.
 *
 * Returns the first page as `query`, and `fetchPage` for the pages behind "Load More", through the
 * same cache entries (`tmdbKeys.search`).
 */
export function useMovieSearch(term: () => string, enabled: () => boolean) {
	const queryClient = useQueryClient();

	const query = createQuery(() => {
		const search = term();
		return {
			queryKey: tmdbKeys.search(search, 1),
			queryFn: () => searchMovies(search, 1),
			enabled: enabled(),
			staleTime: MOVIE_SEARCH_STALE_TIME,
		};
	});

	function fetchPage(search: string, page: number): Promise<MovieSearchPage> {
		return queryClient.fetchQuery({
			queryKey: tmdbKeys.search(search, page),
			queryFn: () => searchMovies(search, page),
			staleTime: MOVIE_SEARCH_STALE_TIME,
		});
	}

	return { query, fetchPage };
}
