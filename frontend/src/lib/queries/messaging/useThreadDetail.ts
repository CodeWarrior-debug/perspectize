import { createQuery } from '@tanstack/svelte-query';
import { graphqlRequest } from '../client';
import { queryKeys } from '../keys';
import { GET_MESSAGE_THREAD, type GetMessageThreadResponse } from './index';

/**
 * One thread's header (participants, read pointers, mute state) for the thread view.
 *
 * `threadId` is a getter so the key follows the route.
 */
export function useThreadDetail(threadId: () => string) {
	return createQuery(() => {
		const id = threadId();
		return {
			queryKey: queryKeys.messaging.threads.detail(id),
			queryFn: async () => {
				const res = await graphqlRequest<GetMessageThreadResponse>(GET_MESSAGE_THREAD, { id });
				return res.messageThread;
			},
			staleTime: 30_000,
		};
	});
}
