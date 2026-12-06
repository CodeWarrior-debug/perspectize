import type { PageLoad } from './$types';
import { browser } from '$app/env';
import { DEMO_MODE } from '#lib/auth/index.js';
import { queryClient } from '#lib/queries/client.js';
import { libraryListRequest } from '#lib/queries/content/index.js';
import { savedLayoutFor } from '#lib/queries/content/libraryListQuery.js';
import { prefetchLibraryList } from '#lib/queries/content/prefetchLibraryList.js';
import { parseGridParams } from '#lib/utils/gridUrlState.js';
import { beginLibraryLoad } from '#lib/rum/libraryListTiming.js';
import { isLibraryListMounted } from '#lib/rum/libraryListMounted.js';

// `/` is where an installed home-screen app starts (manifest `start_url`). The page itself forwards signed-in visitors to /content-library;
// starting the list here too keeps the head start (fetching in parallel with Clerk) for anyone
// who lands on `/`.
export const load: PageLoad = ({ url }) => {
	if (__RUM_TIMING_LIBRARY_LIST__ && !isLibraryListMounted()) beginLibraryLoad(performance.now());
	if (!browser || DEMO_MODE) return;
	const params = parseGridParams(url.searchParams);
	void prefetchLibraryList(queryClient, libraryListRequest(params, null, savedLayoutFor(params)));
};
