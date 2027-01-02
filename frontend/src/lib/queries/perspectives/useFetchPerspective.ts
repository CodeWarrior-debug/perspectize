import { useQueryClient } from '@tanstack/svelte-query';
import { graphqlRequest } from '../client';
import { queryKeys } from '../keys';
import { PERSPECTIVE_BY_ID, type PerspectiveByIdResponse, type PerspectiveItem } from './index';

/**
 * One perspective by id, for an editor opened on a row the viewer's capped by-user list may not
 * hold. Resolves to null when the server has no such row the viewer may read. It is a one-off
 * fetch rather than a subscription, so no request is made until an editor asks for the row.
 * It shares the `perspectives.detail(id)` key, which every edit and delete evicts.
 */
export function useFetchPerspective() {
	const queryClient = useQueryClient();

	return async (id: string): Promise<PerspectiveItem | null> => {
		const data = await queryClient.fetchQuery({
			queryKey: queryKeys.perspectives.detail(id),
			queryFn: () => graphqlRequest<PerspectiveByIdResponse>(PERSPECTIVE_BY_ID, { id }),
			staleTime: 60 * 1000,
		});
		return data.perspectiveByID;
	};
}
