import type { PageLoad } from './$types';
import { browser } from '$app/env';
import { DEMO_MODE } from '#lib/auth/index.js';
import { queryClient } from '#lib/queries/client.js';
import { libraryListRequest } from '#lib/queries/content/index.js';
import { savedLayoutFor } from '#lib/queries/content/libraryListQuery.js';
import { prefetchLibraryList } from '#lib/queries/content/prefetchLibraryList.js';
import { parseGridParams } from '#lib/utils/gridUrlState.js';
import { beginLibraryLoad } from '#lib/rum/libraryListTiming.js';
import {
	isLibraryListMounted,
	setLandingBegan,
	takeLibraryLoadCarry,
} from '#lib/rum/libraryListLoadState.js';

// `/` is where an installed home-screen app starts (manifest `start_url`). The page itself forwards signed-in visitors to /content-library;
// starting the list here too keeps the head start (fetching in parallel with Clerk) for anyone
// who lands on `/`.
export const load: PageLoad = ({ url }) => {
	if (__RUM_TIMING_LIBRARY_LIST__) {
		// Begins a record only when no Library list is mounted, as the Library's own load does. The
		// landing hop carries the record only when this flag says a record was begun here.
		const begin = !isLibraryListMounted();
		// A carry left by an earlier hop that never reached the Library is stale: clear it either way.
		takeLibraryLoadCarry();
		if (begin) beginLibraryLoad(performance.now());
		setLandingBegan(begin);
	}
	if (!browser || DEMO_MODE) return;
	const params = parseGridParams(url.searchParams);
	void prefetchLibraryList(queryClient, libraryListRequest(params, null, savedLayoutFor(params)));
};
