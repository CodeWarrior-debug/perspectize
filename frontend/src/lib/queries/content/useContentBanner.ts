import { createQuery } from '@tanstack/svelte-query';
import { graphqlRequest } from '../client';
import { queryKeys } from '../keys';
import { GET_CONTENT, type LengthDisplay } from './index';

/**
 * The header fields the Compare page shows for its content. GET_CONTENT does not return
 * channelTitle/description/tags, so the banner is limited to these.
 */
export interface CompareContentBanner {
	id: string;
	name: string;
	url: string | null;
	contentType?: string;
	verseStartID?: number | null;
	verseEndID?: number | null;
	displayTitle?: string | null;
	length: number | null;
	lengthUnits: string | null;
	lengthDisplay?: LengthDisplay | null;
}

export interface GetContentResponse {
	contentByID: CompareContentBanner | null;
}

/**
 * The Compare page's content banner (GET_CONTENT). Keyed under `content.banner`, a separate entry
 * from `content.detail` because the two queries select different fields.
 *
 * `contentId` is a getter so the key follows the prop.
 */
export function useContentBanner(contentId: () => string) {
	return createQuery(() => {
		const id = contentId();
		return {
			queryKey: queryKeys.content.banner(id),
			queryFn: () => graphqlRequest<GetContentResponse>(GET_CONTENT, { id }),
		};
	});
}
