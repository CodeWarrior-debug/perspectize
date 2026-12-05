import { createQuery } from '@tanstack/svelte-query';
import { graphqlRequest } from '../client';
import { queryKeys } from '../keys';
import { LIST_CONTENT, type ContentResponse } from '../content/index';

/**
 * The viewer's library, used on the Discover page to mark results that are already added.
 * Capped at the API's max page size (100); libraries larger than that are only partly marked.
 */
export function useDiscoverLibrary() {
	return createQuery(() => ({
		queryKey: queryKeys.content.lists(),
		queryFn: () => graphqlRequest<ContentResponse>(LIST_CONTENT, { first: 100, includeTotalCount: false }),
	}));
}
