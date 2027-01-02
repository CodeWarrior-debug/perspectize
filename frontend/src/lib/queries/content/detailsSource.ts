import type { ContentItem } from './index';

/**
 * The row a details modal shows: the fetched full row (GET_CONTENT_DETAILS) merged over the list
 * row. The fetched fields win, and a field only the list row carries (the client-filled
 * `addedByUsername`) stays. Either row alone is shown as is; neither is null.
 */
export function detailsSource(
	fetched: ContentItem | null | undefined,
	listRow: ContentItem | null | undefined,
): ContentItem | null {
	if (fetched && listRow) return { ...listRow, ...fetched };
	return fetched ?? listRow ?? null;
}
