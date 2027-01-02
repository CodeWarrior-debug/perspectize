import { createQuery } from '@tanstack/svelte-query';
import { BOOK_SEARCH_STALE_TIME, lookupBookByIsbn, openLibraryKeys } from '#lib/services/openLibraryApi.js';

/**
 * Open Library lookup for one ISBN. Both arguments are getters: `isbn` is the normalised number
 * (the key), and `enabled` is true only once the number is complete and its check digit matches,
 * so a typo never reaches Open Library.
 */
export function useBookIsbnLookup(isbn: () => string, enabled: () => boolean) {
	return createQuery(() => {
		const number = isbn();
		return {
			queryKey: openLibraryKeys.isbn(number),
			queryFn: () => lookupBookByIsbn(number),
			enabled: enabled(),
			staleTime: BOOK_SEARCH_STALE_TIME,
		};
	});
}
