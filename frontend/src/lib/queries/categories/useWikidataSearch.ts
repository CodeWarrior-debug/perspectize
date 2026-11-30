import { createQuery, keepPreviousData } from '@tanstack/svelte-query';
import { graphqlClient } from '../client';
import { queryKeys } from '../keys';
import { WIKIDATA_SEARCH, type WikidataSearchResponse } from './index';

/**
 * Wikidata category search for the category typeahead. Only runs for a term of two or more
 * characters. The previous results stay on screen while the next term loads (keepPreviousData).
 *
 * `term` is a getter so the key follows the debounced search term.
 */
export function useWikidataSearch(term: () => string) {
	return createQuery(() => {
		const query = term();
		return {
			queryKey: queryKeys.categories.search(query),
			queryFn: () =>
				graphqlClient.request<WikidataSearchResponse>(WIKIDATA_SEARCH, {
					query,
					language: 'en',
					limit: 10,
				}),
			enabled: query.length >= 2,
			placeholderData: keepPreviousData,
			staleTime: 5 * 60 * 1000,
		};
	});
}
