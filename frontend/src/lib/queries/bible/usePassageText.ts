import { createQuery } from '@tanstack/svelte-query';
import { graphqlRequest } from '../client';
import { queryKeys } from '../keys';
import { PASSAGE_TEXT_QUERY, type PassageTextResponse } from './index';

/**
 * One passage's text (PASSAGE_TEXT_QUERY). Verse text never changes, so the entry never goes stale.
 *
 * `params` is a getter so the key follows the verse range. `enabled: false` (a passage over the
 * display cap) keeps the query idle, so no request is made.
 */
export function usePassageText(params: () => { startVerseId: number; endVerseId: number; enabled: boolean }) {
	return createQuery(() => {
		const { startVerseId, endVerseId, enabled } = params();
		return {
			queryKey: queryKeys.bible.passageText(startVerseId, endVerseId),
			queryFn: () => graphqlRequest<PassageTextResponse>(PASSAGE_TEXT_QUERY, { startVerseId, endVerseId }),
			enabled,
			staleTime: Infinity,
		};
	});
}
