/**
 * Cache eviction after an add hook creates content. Every add hook
 * (useAddVideo, useAddBook, useAddMovie, useAddPassage, useCreateWebPage,
 * useCreateWebsite) ends its onSuccess here, so the rule for which cached lists
 * can take the new row lives in one place.
 *
 * Two kinds of list sit under `queryKeys.content.lists()`:
 * - Library lists (`queryKeys.content.list(filters)`) cache a ContentResponse,
 *   `{ content: { items, totalCount } }`. A new row can be prepended to one only if
 *   it carries every field that list selects (its key's field set); otherwise the
 *   list refetches rather than show a partial row.
 * - Everything else (claims, the compare and item pickers) caches another
 *   shape, so it can't be patched and is only marked stale.
 */
import type { Query, QueryClient, QueryKey } from '@tanstack/svelte-query';
import { queryKeys } from '../keys';
import type { ContentItem, ContentResponse } from './index';
import { LIBRARY_BASE } from '#lib/utils/libraryColumns/base.js';
import { libraryFragmentsByName } from '#lib/utils/libraryColumns/index.js';

const LISTS_KEY = queryKeys.content.lists();

/**
 * True for a library list key: the lists prefix plus one filters object. The
 * claims and picker keys add a string segment after the prefix, so they don't match.
 */
export function isLibraryListKey(queryKey: QueryKey): boolean {
	if (queryKey.length !== LISTS_KEY.length + 1) return false;
	if (!LISTS_KEY.every((part, i) => queryKey[i] === part)) return false;
	const filters = queryKey[LISTS_KEY.length];
	return typeof filters === 'object' && filters !== null;
}

const isLibraryList = (query: Query) => isLibraryListKey(query.queryKey);

/** The fragment names in a library list key's `fields` (`''` or no entry = base only). */
function fragmentNames(queryKey: QueryKey): string[] {
	const filters = queryKey[LISTS_KEY.length] as { fields?: unknown } | undefined;
	return typeof filters?.fields === 'string' && filters.fields !== '' ? filters.fields.split(',') : [];
}

/** The fields a library list selects: the base, then each fragment its key's `fields` names. */
function listFieldsForKey(queryKey: QueryKey): readonly string[] {
	const fragments = libraryFragmentsByName();
	const named = fragmentNames(queryKey).flatMap((name) => fragments.get(name)?.fields ?? []);
	return [...new Set([...LIBRARY_BASE.fields, ...named])];
}

/**
 * True when `row` has every field the list selects (present, even if null). A list naming a
 * fragment no column has is never covered: what it holds can't be known.
 */
function rowCoversList(row: ContentItem, queryKey: QueryKey): boolean {
	const fragments = libraryFragmentsByName();
	if (!fragmentNames(queryKey).every((name) => fragments.has(name))) return false;
	return listFieldsForKey(queryKey).every((field) => field in row);
}

/** Prepends `row` to a library list. Any other shape is returned unchanged. */
function prependRow(old: ContentResponse | undefined, row: ContentItem): ContentResponse | undefined {
	if (!old?.content || !Array.isArray(old.content.items)) return old;
	return {
		...old,
		content: {
			...old.content,
			items: [row, ...old.content.items],
			totalCount: (old.content.totalCount ?? 0) + 1,
		},
	};
}

/**
 * Evicts the content lists after a create.
 *
 * - Without `created` (find-or-create, where the server can't say whether the
 *   row is new), every content list is invalidated and refetches when mounted.
 * - With `created` (a genuinely new row), each library list whose fields the row
 *   has gets it prepended and is marked stale without a refetch. A library list
 *   needing a field the row lacks is invalidated (refetches when mounted), never
 *   given a partial row. Claims and pickers can't take a row, so they are marked
 *   stale too.
 */
export function evictAfterContentCreated(queryClient: QueryClient, created?: ContentItem | null): void {
	queryClient.invalidateQueries({ queryKey: queryKeys.metrics.lists() });
	if (!created) {
		queryClient.invalidateQueries({ queryKey: LISTS_KEY });
		return;
	}
	const takesRow = (query: Query) => isLibraryList(query) && rowCoversList(created, query.queryKey);
	queryClient.setQueriesData<ContentResponse>({ queryKey: LISTS_KEY, predicate: takesRow }, (old) =>
		prependRow(old, created),
	);
	queryClient.invalidateQueries({ queryKey: LISTS_KEY, predicate: (q) => isLibraryList(q) && !takesRow(q) });
	queryClient.invalidateQueries({
		queryKey: LISTS_KEY,
		predicate: (q) => !isLibraryList(q) || takesRow(q),
		refetchType: 'none',
	});
}
