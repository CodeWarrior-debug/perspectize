import { createQuery } from '@tanstack/svelte-query';
import { browser } from '$app/env';
import { useAuthState } from '#lib/auth/useAuthState.js';
import { graphqlRequest } from '../client';
import { queryKeys } from '../keys';
import {
	LIST_CONTENT_METRICS,
	METRICS_STALE_TIME_MS,
	type ContentMetricsArgs,
	type ContentMetricsResponse,
} from './index';
import { keepPreviousWhen } from './keepPrevious';

/** Exact variables sent to LIST_CONTENT_METRICS; also mirrored into the cache key. */
export function contentMetricsVariables(args: ContentMetricsArgs): Record<string, unknown> {
	return {
		columns: args.columns,
		filter: args.filter ?? undefined,
		columnRanges: args.columnRanges ?? undefined,
		minContributors: args.minContributors ?? 0,
		sort: args.sort ?? undefined,
		first: args.first ?? (args.last == null ? 25 : undefined),
		after: args.after ?? undefined,
		last: args.last ?? undefined,
		before: args.before ?? undefined,
		includeTotalCount: args.includeTotalCount ?? false,
		scope: args.scope ?? 'EVERYONE',
		gatherAll: args.gatherAll ?? false,
	};
}

/** Cache key for `contentMetrics`, mirroring every query variable and the active viewer. */
export function contentMetricsQueryKey(args: ContentMetricsArgs, viewerId: string | null) {
	return queryKeys.metrics.list({
		...contentMetricsVariables(args),
		viewerId: viewerId ?? 'anonymous',
	});
}

/** Fetches paginated content rows paired with aggregated perspective metrics. */
export function useContentMetrics(args: () => ContentMetricsArgs, enabled: () => boolean = () => true) {
	const auth = useAuthState();
	return createQuery(() => {
		const currentArgs = args();
		const variables = contentMetricsVariables(currentArgs);
		return {
			queryKey: queryKeys.metrics.list({ ...variables, viewerId: auth.userId ?? 'anonymous' }),
			queryFn: () => graphqlRequest<ContentMetricsResponse>(LIST_CONTENT_METRICS, variables),
			staleTime: METRICS_STALE_TIME_MS,
			placeholderData: keepPreviousWhen({ viewerId: auth.userId ?? 'anonymous', scope: variables.scope }),
			enabled: browser && auth.isLoaded && enabled(),
		};
	});
}
