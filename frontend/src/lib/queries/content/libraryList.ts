/**
 * The Activity list request: the one place that decides the TanStack key, the query text and the
 * variables for a URL state and column layout. ContentLibrary and the route prefetch
 * (routes/content-library/+page.ts and routes/+page.ts) both call this, so the key and the request
 * cannot drift apart.
 *
 * Pure: no runes, no network, no Clerk, so it can run at route load.
 */
import { queryKeys } from '#lib/queries/keys.js';
import type { ColumnLayout } from '#lib/utils/columnLayouts.js';
import { sortsToGraphQL, urlParamsToGraphQLFilter, type GridParams } from '#lib/utils/gridUrlState.js';
import { libraryListQuery } from './libraryListQuery';

/** Rows fetched on first load in Loaded mode. 50 rather than 100 halves the payload. */
export const LOADED_MODE_FIRST = 50;

/** Freshness window for the Activity list. A prefetch inside it is reused without a second request. */
export const LIBRARY_LIST_STALE_TIME_MS = 60 * 1000;

/**
 * Cursor stack after a loaded "All"-mode page. `cursors[n]` is the cursor for page n + 1, so the
 * stack grows only when `pageNum` is the furthest page known. Returns the same array when nothing
 * changes. ContentLibrary calls this from an effect on the data, not from queryFn, so a cache hit
 * (the route prefetch, or a remount inside staleTime) still advances the stack.
 */
export function cursorsAfterPage(
	cursors: (string | null)[],
	pageNum: number,
	pageInfo: { hasNextPage: boolean; endCursor: string | null },
): (string | null)[] {
	if (!pageInfo.hasNextPage || !pageInfo.endCursor) return cursors;
	if (cursors.length !== pageNum) return cursors;
	return [...cursors, pageInfo.endCursor];
}

/**
 * Builds the Activity list key and request for `params` at cursor `after` (null = first page).
 * `layout` is the view's saved column layout (savedLayoutFor), or null for its default columns;
 * the query selects those columns' fields, and the key carries the field set as `fields`.
 */
export function libraryListRequest(params: GridParams, after: string | null, layout: ColumnLayout | null) {
	const isAll = params.mode === 'all';
	const graphqlSorts = sortsToGraphQL(params.sorts);
	const sortBy = isAll ? (graphqlSorts?.[0]?.field ?? 'UPDATED_AT') : 'UPDATED_AT';
	const sortOrder = isAll ? (graphqlSorts?.[0]?.order ?? 'DESC') : 'DESC';
	const sorts = isAll ? graphqlSorts : undefined;
	// "All" mode filters on the server by every URL filter. "Loaded" mode sends only Type
	// and User, which must search all content and not just the loaded rows; the rest stays
	// client-side.
	const { type = '', user = '' } = params.filters;
	const filter = urlParamsToGraphQLFilter(isAll ? params.filters : { type, user }, params.q, params.qFields);
	const { query, fieldSetKey, fields, viewerScoped } = libraryListQuery(params, layout);

	return {
		queryKey: queryKeys.content.list({
			sortBy,
			sortOrder,
			sorts,
			search: params.q,
			searchFields: params.qFields,
			first: params.pageSize,
			after,
			filter: filter as Record<string, unknown> | undefined,
			mode: params.mode,
			fields: fieldSetKey,
		}),
		variables: {
			first: isAll ? params.pageSize : LOADED_MODE_FIRST,
			after: isAll ? after : null,
			sortBy,
			sortOrder,
			sorts,
			filter,
			includeTotalCount: true,
		},
		query,
		fieldSetKey,
		fields,
		viewerScoped,
	};
}
