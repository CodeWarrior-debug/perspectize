import { useSetPrimaryCategory } from '#lib/queries/categories/useSetPrimaryCategory.js';
import type { WikidataSearchResult } from '#lib/queries/categories/index.js';

/** The category a row already has, as the typeahead shows it. */
export interface LibraryCategory {
	label: string;
	wikidataQid: string;
	wikipediaUrl?: string | null;
}

/**
 * The Library's category typeahead popover: opened from a Category cell, and choosing a result
 * sets that row's primary category. Call during component init (it creates a mutation hook).
 */
export function createLibraryCategoryPopover() {
	let open = $state(false);
	let contentId = $state<number | null>(null);
	let current = $state<LibraryCategory | null>(null);
	let position = $state({ x: 0, y: 0 });

	const setPrimaryCategory = useSetPrimaryCategory();

	return {
		get open() {
			return open;
		},
		get contentId() {
			return contentId;
		},
		get current() {
			return current;
		},
		get position() {
			return position;
		},
		show(id: number, category: LibraryCategory | null, at: { x: number; y: number }) {
			contentId = id;
			current = category;
			position = at;
			open = true;
		},
		close() {
			open = false;
		},
		select(result: WikidataSearchResult) {
			if (contentId == null) return;
			setPrimaryCategory.mutate({
				contentId,
				qid: result.qid,
				label: result.label,
				description: result.description ?? undefined,
				entityType: result.entityType ?? undefined,
			});
			open = false;
		},
	};
}
