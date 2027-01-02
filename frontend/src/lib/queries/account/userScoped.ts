import type { Query, QueryClient, QueryKey } from '@tanstack/svelte-query';
import { queryKeys } from '../keys';

/**
 * Key prefixes whose cached data is identical for every viewer. Each entry was checked end to
 * end: the frontend GraphQL selection and the backend resolver, service and repository read no
 * viewer. Nothing else is allowlisted, so a key added later is evicted on an account change
 * until someone verifies it and adds it here.
 *
 * - bible passages: PassageText and PassageInterlinear (resolvers in content.resolvers.go, which
 *   call ContentService.PassageText / PassageInterlinear, reading only the verse range).
 * - Wikidata search: WikidataSearch (category.resolvers.go -> CategoryService.SearchWikidata,
 *   a proxy to the Wikidata API with no viewer input).
 *
 * Content rows are NOT here: content reads return the viewer's own private rows too (see
 * applyContentVisibility in gorm_content_repository.go), so they are viewer-dependent.
 */
const VIEWER_INDEPENDENT_PREFIXES: readonly (readonly unknown[])[] = [
	queryKeys.bible.passages(),
	queryKeys.bible.interlinears(),
	queryKeys.categories.searches(),
];

function hasPrefix(key: readonly unknown[], prefix: readonly unknown[]): boolean {
	return prefix.length <= key.length && prefix.every((part, i) => key[i] === part);
}

/** True only for a key on the viewer-independent allowlist. Everything else is evicted. */
export function isViewerIndependentKey(key: QueryKey): boolean {
	return VIEWER_INDEPENDENT_PREFIXES.some((prefix) => hasPrefix(key, prefix));
}

/**
 * Wipes every cached query except the allowlisted viewer-independent ones. Runs when the
 * signed-in account changes (sign-out, sign-in, switch), so nothing viewer-dependent, including
 * the Library list and content rows, survives an account change.
 *
 * An entry that a mounted component still observes stays in the cache, reset to empty, and
 * refetches at once if its observer is enabled. Removing it instead would leave the observer on a
 * dead entry that never receives data again: right after an in-page sign-in, the newly mounted
 * signed-in tree has already started its queries, and its `me` observer would wait forever.
 * Entries nothing observes are removed and refetch on next use.
 */
export function evictAllExceptViewerIndependentQueries(client: QueryClient): void {
	const viewerDependent = (query: Query) => !isViewerIndependentKey(query.queryKey);
	// Cancel first: a reset does not stop a request already sent with the previous account's
	// token, whose response would otherwise land in the emptied entry.
	void client.cancelQueries({ predicate: viewerDependent });
	client.removeQueries({ predicate: (query) => viewerDependent(query) && query.getObserversCount() === 0 });
	void client.resetQueries({ predicate: viewerDependent });
}
