import { createQuery, useQueryClient } from '@tanstack/svelte-query';
import {
	BOOK_SEARCH_STALE_TIME,
	openLibraryKeys,
	searchBooks,
	type BookSearchPage,
} from '#lib/services/openLibraryApi.js';

/**
 * Open Library book search for the Discover page. `term` and `enabled` are getters: the debounced
 * term drives the key, and `enabled` keeps short input from reaching Open Library.
 *
 * Returns the first page as `query`, and `fetchPage` for the pages behind "Load More". `fetchPage`
 * goes through the same cache entries (`openLibraryKeys.search`), so a page loaded once is not
 * fetched again.
 */
export function useBookSearch(term: () => string, enabled: () => boolean) {
	const queryClient = useQueryClient();

	const query = createQuery(() => {
		const search = term();
		return {
			queryKey: openLibraryKeys.search(search, 1),
			queryFn: () => searchBooks(search, 1),
			enabled: enabled(),
			staleTime: BOOK_SEARCH_STALE_TIME,
		};
	});

	function fetchPage(search: string, page: number): Promise<BookSearchPage> {
		return queryClient.fetchQuery({
			queryKey: openLibraryKeys.search(search, page),
			queryFn: () => searchBooks(search, page),
			staleTime: BOOK_SEARCH_STALE_TIME,
		});
	}

	return { query, fetchPage };
}
