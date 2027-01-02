import { createQuery } from '@tanstack/svelte-query';
import { graphqlRequest } from '../client';
import { queryKeys } from '../keys';
import { PASSAGE_INTERLINEAR_QUERY, type PassageInterlinearResponse } from './index';

/**
 * The original-language (interlinear) alignment for one passage. The alignment data never changes,
 * so the entry never goes stale. Mounted only once the reader asks for the original language.
 *
 * `params` is a getter so the key follows the verse range.
 */
export function usePassageInterlinear(params: () => { startVerseId: number; endVerseId: number }) {
	return createQuery(() => {
		const { startVerseId, endVerseId } = params();
		return {
			queryKey: queryKeys.bible.passageInterlinear(startVerseId, endVerseId),
			queryFn: () =>
				graphqlRequest<PassageInterlinearResponse>(PASSAGE_INTERLINEAR_QUERY, { startVerseId, endVerseId }),
			staleTime: Infinity,
		};
	});
}
