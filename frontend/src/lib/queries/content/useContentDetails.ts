import { createQuery, useQueryClient, type QueryClient } from '@tanstack/svelte-query';
import { browser } from '$app/env';
import { graphqlRequest } from '../client';
import { GET_CONTENT_DETAILS, type ContentDetailsResponse, type ContentItem } from './index';
import { queryKeys } from '../keys';

/** Key, request and freshness of one full content row; shared by the query and the hover prefetch. */
export function contentDetailsOptions(contentId: string) {
	return {
		queryKey: queryKeys.content.row(contentId),
		queryFn: () => graphqlRequest<ContentDetailsResponse>(GET_CONTENT_DETAILS, { id: contentId }),
		staleTime: 60 * 1000,
	};
}

/**
 * One full content row (every field any Library column can select). A Library list row holds only
 * the fields its columns select, so the details modal fetches this whenever it opens; it is also
 * the row for an item that isn't in a loaded list (an Activity deep link `?open=<id>`, a Plan
 * todo's "View content"). `enabled` lets a caller skip the fetch.
 */
export function useContentDetails(contentId: () => string | null, enabled: () => boolean = () => true) {
	return createQuery(() => ({
		...contentDetailsOptions(contentId() ?? ''),
		enabled: browser && contentId() !== null && enabled(),
	}));
}

/**
 * Starts fetching a content row ahead of its details modal (row hover). Inside the row's
 * staleTime a repeat prefetch makes no request, and the modal then reads the cached row.
 */
export function usePrefetchContentDetails(): (contentId: string) => void {
	const queryClient = useQueryClient();
	return (contentId) => void queryClient.prefetchQuery(contentDetailsOptions(contentId));
}

/**
 * Merges a mutation's updated fields into the cached full row of that content, so an open or
 * prefetched details modal shows the edit. Fields the mutation doesn't return stay as cached; a
 * row that was never fetched is not created.
 */
export async function mergeIntoContentRow(queryClient: QueryClient, updated: Partial<ContentItem> & { id: string }) {
	const queryKey = queryKeys.content.row(updated.id);
	const filters = { queryKey, exact: true };
	const fetchStatus = queryClient.getQueryState(queryKey)?.fetchStatus;
	const wasReading = fetchStatus !== undefined && fetchStatus !== 'idle';
	await queryClient.cancelQueries(filters);
	const merged = queryClient.setQueryData<ContentDetailsResponse>(queryKey, (old) =>
		old?.contentByID ? { ...old, contentByID: { ...old.contentByID, ...updated } } : old,
	);
	// Restart a canceled first read; a partial mutation response cannot fill the detail cache.
	if (!merged?.contentByID && wasReading) await queryClient.invalidateQueries(filters);
}
