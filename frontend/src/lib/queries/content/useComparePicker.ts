import { createQuery } from '@tanstack/svelte-query';
import { graphqlRequest } from '../client';
import { queryKeys } from '../keys';
import { LIST_COMPARABLE_CONTENT, type ListComparableContentResponse } from './index';

/**
 * Content with two or more visible perspectives, for the Compare empty-state picker. Filtered
 * server-side (see LIST_COMPARABLE_CONTENT). Keyed by the debounced search term.
 *
 * `search` is a getter so the key follows the typed term.
 */
export function useComparePicker(search: () => string) {
	return createQuery(() => {
		const term = search();
		return {
			queryKey: queryKeys.content.comparePicker(term),
			queryFn: () =>
				graphqlRequest<ListComparableContentResponse>(LIST_COMPARABLE_CONTENT, {
					first: 40,
					// 2+ perspectives is the minimum for a comparison to mean anything.
					// Filtered server-side, before the page limit, so older content
					// with several perspectives isn't pushed out by newer rows with none.
					filter: term ? { search: term, minPerspectiveCount: 2 } : { minPerspectiveCount: 2 },
				}),
			staleTime: 30 * 1000,
		};
	});
}
