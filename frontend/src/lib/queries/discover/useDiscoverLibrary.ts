import { createQuery } from '@tanstack/svelte-query';
import { graphqlRequest } from '../client';
import { queryKeys } from '../keys';
import { DISCOVER_LIBRARY, type DiscoverLibraryResponse } from '../content/index';

/**
 * The viewer's library, used on the Discover page to mark results that are already added.
 * Capped at the API's max page size (100); libraries larger than that are only partly marked.
 */
export function useDiscoverLibrary() {
	return createQuery(() => ({
		queryKey: queryKeys.content.discoverLibrary(),
		queryFn: () => graphqlRequest<DiscoverLibraryResponse>(DISCOVER_LIBRARY),
	}));
}
