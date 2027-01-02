import { cursorsAfterPage } from '#lib/queries/content/libraryList.js';

/** Page number and cursor stack for a server-paged table, as the Library keeps them. */
export function createPaging() {
	let pageNum = $state(1);
	let cursors = $state.raw<(string | null)[]>([null]);
	return {
		get pageNum() {
			return pageNum;
		},
		get after() {
			return cursors[pageNum - 1] ?? null;
		},
		/** Notes where the next page starts. A placeholder is the previous page, so it says nothing. */
		record(pageInfo: { hasNextPage: boolean; endCursor: string | null } | undefined, placeholder: boolean) {
			if (pageInfo && !placeholder) cursors = cursorsAfterPage(cursors, pageNum, pageInfo);
		},
		next() {
			if (pageNum < cursors.length) pageNum += 1;
		},
		prev() {
			if (pageNum > 1) pageNum -= 1;
		},
		reset() {
			pageNum = 1;
			cursors = [null];
		},
	};
}
