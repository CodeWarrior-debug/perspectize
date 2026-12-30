import { createQuery } from '@tanstack/svelte-query';
import { browser } from '$app/env';
import { useAuthState } from '#lib/auth/useAuthState.js';
import { graphqlRequest } from '../client';
import { queryKeys } from '../keys';
import {
	LIST_PERSPECTIVES_PAGE,
	METRICS_STALE_TIME_MS,
	type PerspectivesPageArgs,
	type PerspectivesPageResponse,
} from './index';
import { keepPreviousWhen } from './keepPrevious';

/** Exact variables sent to LIST_PERSPECTIVES_PAGE; also mirrored into the cache key. */
export function perspectivesPageVariables(args: PerspectivesPageArgs): Record<string, unknown> {
	return {
		first: args.first ?? (args.last == null ? 25 : undefined),
		after: args.after ?? undefined,
		last: args.last ?? undefined,
		before: args.before ?? undefined,
		sortBy: args.sortBy ?? 'UPDATED_AT',
		sortOrder: args.sortOrder ?? 'DESC',
		includeTotalCount: args.includeTotalCount ?? false,
		filter: args.filter ?? undefined,
		metricSort: args.metricSort ?? undefined,
		extraMetrics: args.extraMetrics ?? [],
	};
}

/** Cache key for the Perspectives tab query, mirroring every variable and the active viewer. */
export function perspectivesPageQueryKey(args: PerspectivesPageArgs, viewerId: string | null) {
	return queryKeys.perspectives.listByQuery({
		...perspectivesPageVariables(args),
		viewerId: viewerId ?? 'anonymous',
	});
}

/** Fetches paginated perspectives with optional metric filtering, sorting, and extra dimensions. */
export function usePerspectivesPage(args: () => PerspectivesPageArgs, enabled: () => boolean = () => true) {
	const auth = useAuthState();
	return createQuery(() => {
		const currentArgs = args();
		const variables = perspectivesPageVariables(currentArgs);
		return {
			queryKey: queryKeys.perspectives.listByQuery({ ...variables, viewerId: auth.userId ?? 'anonymous' }),
			queryFn: () => graphqlRequest<PerspectivesPageResponse>(LIST_PERSPECTIVES_PAGE, variables),
			staleTime: METRICS_STALE_TIME_MS,
			placeholderData: keepPreviousWhen({
				viewerId: auth.userId ?? 'anonymous',
				scope: currentArgs.filter?.scope,
				contentID: currentArgs.filter?.contentID,
			}),
			enabled: browser && auth.isLoaded && enabled(),
		};
	});
}
