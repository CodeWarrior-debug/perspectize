import { createQuery } from '@tanstack/svelte-query';
import { graphqlRequest } from '../client';
import { queryKeys } from '../keys';
import {
	LIST_PERSPECTIVES_BY_CONTENT,
	MAX_PERSPECTIVES_PER_LIST,
	type ListPerspectivesByContentResponse,
} from './index';

/**
 * Every perspective on one content (the Compare page's rows). The key is `listByContent`, the same
 * one perspectiveCache.ts patches after a create or update, so those writes reach this query.
 *
 * `contentId` is a getter so the key follows the prop.
 */
export function useContentPerspectives(contentId: () => string) {
	return createQuery(() => {
		const id = Number(contentId());
		return {
			queryKey: queryKeys.perspectives.listByContent(id),
			queryFn: () =>
				graphqlRequest<ListPerspectivesByContentResponse>(LIST_PERSPECTIVES_BY_CONTENT, {
					contentID: id,
					first: MAX_PERSPECTIVES_PER_LIST,
				}),
		};
	});
}
