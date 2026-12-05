import { createQuery } from '@tanstack/svelte-query';
import { graphqlRequest } from '../client';
import { queryKeys } from '../keys';
import { LIST_CONTENT, type ContentResponse } from './index';

/**
 * The onboarding coach's small library read: the viewer's recent content, used for the step 2
 * target and the empty-library branch. Keyed per user under `queryKeys.content.onboardingCoach`.
 *
 * Both arguments are getters so the key and `enabled` follow the coach's props.
 */
export function useOnboardingCoachLibrary(params: () => { userId: number; enabled: boolean }) {
	return createQuery(() => ({
		queryKey: queryKeys.content.onboardingCoach(params().userId),
		queryFn: () =>
			graphqlRequest<ContentResponse>(LIST_CONTENT, {
				first: 50,
				sortBy: 'UPDATED_AT',
				sortOrder: 'DESC',
				includeTotalCount: true,
			}),
		enabled: params().enabled,
		staleTime: 30_000,
	}));
}
