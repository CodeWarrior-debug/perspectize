import { gql } from 'graphql-request';
import type { ContentFilterInput, WebPageListMeta } from '#lib/queries/content/index.js';
import type { FeelingEntry } from '#lib/queries/perspectives/index.js';
import type {
	ContentMetricsScope,
	MetricAggregator,
	PerspectiveMetric,
	PerspectiveScope,
} from '#lib/utils/perspectivesMetrics/registry.js';

export const METRICS_STALE_TIME_MS = 45_000;

export interface FeelingKeyInput {
	emoji: string;
	label?: string | null;
}

export interface MetricRefInput {
	metric: PerspectiveMetric;
	feeling?: FeelingKeyInput | null;
}

export interface MetricColumnInput {
	metric: MetricRefInput;
	aggregator: MetricAggregator;
}

export interface MetricColumnRangeInput {
	column: MetricColumnInput;
	min?: number | null;
	max?: number | null;
}

export interface ContentMetricsSortInput {
	column?: MetricColumnInput | null;
	contentField?: string | null;
	order: 'ASC' | 'DESC';
}

export interface MetricRangeInput {
	metric: MetricRefInput;
	min?: number | null;
	max?: number | null;
}

export interface PerspectiveMetricSortInput {
	metric: MetricRefInput;
	order: 'ASC' | 'DESC';
}

export type ContentMetricsArgs = {
	columns: MetricColumnInput[];
	filter?: ContentFilterInput | null;
	columnRanges?: MetricColumnRangeInput[] | null;
	minContributors?: number;
	sort?: ContentMetricsSortInput | null;
	first?: number;
	after?: string | null;
	last?: number;
	before?: string | null;
	includeTotalCount?: boolean;
	scope?: ContentMetricsScope;
	gatherAll?: boolean;
};

export interface MetricAggregates {
	count: number;
	avg: number | null;
	median: number | null;
	min: number | null;
	max: number | null;
	stddev: number | null;
}

export interface MetricCell {
	value: number | null;
	n: number;
	lowSample: boolean;
	mine: number | null;
	all: MetricAggregates | null;
}

export interface MetricsPageInfo {
	hasNextPage: boolean;
	hasPreviousPage: boolean;
	startCursor: string | null;
	endCursor: string | null;
}

export interface ContentMetricsContentRef {
	id: string;
	name: string;
	url: string | null;
	contentType: string;
	addedByUserID: string;
	channelTitle: string | null;
	publishedAt: string | null;
	displayTitle: string | null;
	verseStartID?: number | null;
	verseEndID?: number | null;
	privacy: 'PUBLIC' | 'PRIVATE';
	movie: Record<string, unknown> | null;
	book: Record<string, unknown> | null;
	webPage: WebPageListMeta | null;
	customFields: { effectiveDate?: string; evaluateBy?: string } | null;
	createdAt: string;
	updatedAt: string;
	addedBy: { id: string; username: string } | null;
	primaryCategory: { id: string; label: string } | null;
}

export interface ContentMetricsRow {
	contributors: number;
	minePerspectiveID: string | null;
	minePrivacy: 'PUBLIC' | 'PRIVATE' | null;
	cells: MetricCell[];
	content: ContentMetricsContentRef;
}

export interface ContentMetricsPage {
	scope: ContentMetricsScope;
	totalCount: number | null;
	pageInfo: MetricsPageInfo;
	items: ContentMetricsRow[];
}

export interface ContentMetricsResponse {
	contentMetrics: ContentMetricsPage;
}

export type PerspectivesPageFilter = {
	userID?: string | number | null;
	contentID?: string | number | null;
	privacy?: 'PUBLIC' | 'PRIVATE' | null;
	scope?: PerspectiveScope | null;
	contentTypes?: string[] | null;
	metricRanges?: MetricRangeInput[] | null;
	search?: string | null;
};

export type PerspectivesPageArgs = {
	first?: number;
	after?: string | null;
	last?: number;
	before?: string | null;
	sortBy?: 'CREATED_AT' | 'UPDATED_AT';
	sortOrder?: 'ASC' | 'DESC';
	includeTotalCount?: boolean;
	filter?: PerspectivesPageFilter | null;
	metricSort?: PerspectiveMetricSortInput | null;
	extraMetrics?: MetricRefInput[];
};

export interface PerspectivesPageContentRef {
	id: string;
	name: string;
	url: string | null;
	contentType: string;
	channelTitle: string | null;
	displayTitle: string | null;
	verseStartID?: number | null;
	verseEndID?: number | null;
	privacy: 'PUBLIC' | 'PRIVATE';
	movie: Record<string, unknown> | null;
	book: Record<string, unknown> | null;
	webPage: WebPageListMeta | null;
	customFields: { effectiveDate?: string; evaluateBy?: string } | null;
}

export interface PerspectivesPageRow {
	id: string;
	userID: string;
	contentID: string | null;
	quality: number | null;
	agreement: number | null;
	importance: number | null;
	confidence: number | null;
	like: string | null;
	review: string | null;
	privacy: 'PUBLIC' | 'PRIVATE';
	description: string | null;
	customFields: Record<string, unknown> | null;
	feelings: FeelingEntry[] | null;
	createdAt: string;
	updatedAt: string;
	metricValues: (number | null)[];
	user: { id: string; username: string } | null;
	content: PerspectivesPageContentRef | null;
}

export interface PerspectivesPageResponse {
	perspectives: {
		totalCount: number | null;
		pageInfo: MetricsPageInfo;
		items: PerspectivesPageRow[];
	};
}

export const LIST_CONTENT_METRICS = gql`
	query ListContentMetrics(
		$columns: [MetricColumnInput!]!
		$filter: ContentFilter
		$columnRanges: [MetricColumnRangeInput!]
		$minContributors: Int
		$sort: ContentMetricsSortInput
		$first: Int
		$after: String
		$last: Int
		$before: String
		$includeTotalCount: Boolean
		$scope: ContentMetricsScope
		$gatherAll: Boolean
	) {
		contentMetrics(
			columns: $columns
			filter: $filter
			columnRanges: $columnRanges
			minContributors: $minContributors
			sort: $sort
			first: $first
			after: $after
			last: $last
			before: $before
			includeTotalCount: $includeTotalCount
			scope: $scope
			gatherAll: $gatherAll
		) {
			scope
			totalCount
			pageInfo {
				hasNextPage
				hasPreviousPage
				startCursor
				endCursor
			}
			items {
				contributors
				minePerspectiveID
				minePrivacy
				cells {
					value
					n
					lowSample
					mine
					all {
						count
						avg
						median
						min
						max
						stddev
					}
				}
				content {
					id
					name
					url
					contentType
					addedByUserID
					channelTitle
					publishedAt
					displayTitle
					verseStartID
					verseEndID
					privacy
					movie
					book
					webPage
					customFields
					createdAt
					updatedAt
					addedBy {
						id
						username
					}
					primaryCategory {
						id
						label
					}
				}
			}
		}
	}
`;

export const LIST_PERSPECTIVES_PAGE = gql`
	query ListPerspectivesPage(
		$first: Int
		$after: String
		$last: Int
		$before: String
		$sortBy: PerspectiveSortBy
		$sortOrder: SortOrder
		$includeTotalCount: Boolean
		$filter: PerspectiveFilter
		$metricSort: PerspectiveMetricSortInput
		$extraMetrics: [MetricRefInput!]! = []
	) {
		perspectives(
			first: $first
			after: $after
			last: $last
			before: $before
			sortBy: $sortBy
			sortOrder: $sortOrder
			includeTotalCount: $includeTotalCount
			filter: $filter
			metricSort: $metricSort
		) {
			totalCount
			pageInfo {
				hasNextPage
				hasPreviousPage
				startCursor
				endCursor
			}
			items {
				id
				userID
				contentID
				quality
				agreement
				importance
				confidence
				like
				review
				privacy
				description
				customFields
				feelings {
					emoji
					label
					intensity
					note
				}
				createdAt
				updatedAt
				metricValues(metrics: $extraMetrics)
				user {
					id
					username
				}
				content {
					id
					name
					url
					contentType
					channelTitle
					displayTitle
					verseStartID
					verseEndID
					privacy
					movie
					book
					webPage
					customFields
				}
			}
		}
	}
`;
