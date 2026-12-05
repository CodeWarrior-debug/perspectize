/** Which empty-state copy the Library shows above its list. */
export type LibraryEmptyStateKind = 'hidden' | 'empty' | 'filtered' | 'search' | 'searchAndFilters';

/**
 * Picks the Library's empty state. It shows only once the list has settled with nothing to display:
 * a pending or failed load has its own state, and any displayed row means nothing is empty.
 * `displayedCount` is the post-filter count. AG Grid's own no-rows overlay fires only when the
 * unfiltered data is empty, so a client-side type filter that matches nothing would leave a blank grid.
 * `hasActiveFilters` covers the grid filters only; the search text is `hasSearch`, so each message
 * names what was applied.
 */
export function libraryEmptyState(input: {
	loading: boolean;
	isError: boolean;
	displayedCount: number;
	hasActiveFilters: boolean;
	hasSearch: boolean;
}): LibraryEmptyStateKind {
	if (input.loading || input.isError || input.displayedCount > 0) return 'hidden';
	if (input.hasSearch) return input.hasActiveFilters ? 'searchAndFilters' : 'search';
	return input.hasActiveFilters ? 'filtered' : 'empty';
}
