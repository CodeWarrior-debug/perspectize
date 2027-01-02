import { createQuery } from '@tanstack/svelte-query';
import { graphqlRequest } from '../client';
import { queryKeys } from '../keys';
import { ONBOARDING_COACH_CONTENT, type OnboardingCoachContentResponse } from './index';

/**
 * The onboarding coach's small library read: the viewer's recent content, used for the step 2
 * target and the empty-library branch. Keyed per user under `queryKeys.content.onboardingCoach`.
 *
 * Both arguments are getters so the key and `enabled` follow the coach's props.
 */
export function useOnboardingCoachLibrary(params: () => { userId: number; enabled: boolean }) {
	return createQuery(() => ({
		queryKey: queryKeys.content.onboardingCoach(params().userId),
		queryFn: () => graphqlRequest<OnboardingCoachContentResponse>(ONBOARDING_COACH_CONTENT),
		enabled: params().enabled,
		staleTime: 30_000,
	}));
}
