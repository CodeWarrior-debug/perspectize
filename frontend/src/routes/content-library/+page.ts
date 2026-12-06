import type { PageLoad } from './$types';
import { browser } from '$app/env';
import { DEMO_MODE } from '#lib/auth/index.js';
import { queryClient } from '#lib/queries/client.js';
import { libraryListRequest } from '#lib/queries/content/index.js';
import { savedLayoutFor } from '#lib/queries/content/libraryListQuery.js';
import { prefetchLibraryList } from '#lib/queries/content/prefetchLibraryList.js';
import { parseGridParams } from '#lib/utils/gridUrlState.js';
import { beginLibraryLoad } from '#lib/rum/libraryListTiming.js';
import { isLibraryListMounted, takeLibraryLoadCarry } from '#lib/rum/libraryListLoadState.js';

// Start the Library list when the route loads, in parallel with Clerk. The root layout renders
// nothing until ClerkLoaded, so ContentLibrary's own query could not start until Clerk finished.
// Not awaited: the page mounts onto whatever is cached. Demo mode has no Clerk gate, so it is skipped.
// The cursor is null because the table's cursor stack starts at [null] on every mount. The saved
// column layout is read as the table reads it, so the field set (and the key) match.
// This load reruns on every URL change while the list stays mounted (it reads the search string),
// so only a load that starts with no list mounted begins a timing record; the rest send nothing.
// Begins before the prefetch: a request timed after this is a miss, not a cache hit.
export const load: PageLoad = ({ url }) => {
	// A load that continues the landing page's record (carried over its hop) begins nothing, and
	// consumes the carry so the next visit starts its own record.
	// A fresh record can still join a pending prefetch from the landing page.
	if (__RUM_TIMING_LIBRARY_LIST__ && !isLibraryListMounted() && !takeLibraryLoadCarry()) {
		beginLibraryLoad(performance.now());
	}
	if (!browser || DEMO_MODE) return;
	const params = parseGridParams(url.searchParams);
	void prefetchLibraryList(queryClient, libraryListRequest(params, null, savedLayoutFor(params)));
};
