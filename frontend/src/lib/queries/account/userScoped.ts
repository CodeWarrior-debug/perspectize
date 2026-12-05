import type { QueryClient, QueryKey } from '@tanstack/svelte-query';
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
 * Removes every cached query except the allowlisted viewer-independent ones. Runs when the
 * signed-in account changes (sign-out, sign-in, switch), so nothing viewer-dependent, including
 * the Library list and content rows, survives an account change; they refetch on next use.
 */
export function evictAllExceptViewerIndependentQueries(client: QueryClient): void {
	client.removeQueries({ predicate: (query) => !isViewerIndependentKey(query.queryKey) });
}
