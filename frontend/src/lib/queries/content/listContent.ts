import { gql } from 'graphql-request';

/**
 * The viewer's own plan todo on a Library row, as LIST_CONTENT selects it. Present only when the
 * query runs with `withPlan` (the plan columns are on); null for a signed-out viewer.
 */
export interface ListPlanTodo {
	id: string;
	action: { label: string };
	priority: number | null;
	status: 'NOT_STARTED' | 'IN_PROGRESS' | 'DONE' | 'DROPPED';
	percentComplete: number;
	/** ISO date, YYYY-MM-DD. */
	dueDate: string | null;
	list: { id: string; name: string } | null;
	listPosition: number | null;
}

/**
 * The Activity list. `myTodos` is viewer-scoped, so it is selected only when `$withPlan` is true
 * (the default is false): the anonymous route prefetch and the Discover list never select it.
 */
export const LIST_CONTENT = gql`
	query ListContent(
		$first: Int
		$after: String
		$sortBy: ContentSortBy = UPDATED_AT
		$sortOrder: SortOrder = DESC
		$sorts: [ContentSortInput!]
		$filter: ContentFilter
		$includeTotalCount: Boolean = true
		$withPlan: Boolean = false
	) {
		content(
			first: $first
			after: $after
			sortBy: $sortBy
			sortOrder: $sortOrder
			sorts: $sorts
			filter: $filter
			includeTotalCount: $includeTotalCount
		) {
			items {
				id
				name
				addedByUserID
				url
				contentType
				verseStartID
				verseEndID
				displayTitle
				length
				lengthUnits
				lengthDisplay {
					source
					precision
				}
				viewCount
				likeCount
				channelTitle
				publishedAt
				tags
				description
				movie
				customFields
				book
				webPage
				primaryCategory {
					id
					wikidataQid
					label
					description
					entityType
					wikipediaUrl
				}
				createdAt
				updatedAt
				myTodos @include(if: $withPlan) {
					id
					action {
						label
					}
					priority
					status
					percentComplete
					dueDate
					list {
						id
						name
					}
					listPosition
				}
			}
			pageInfo {
				hasNextPage
				hasPreviousPage
				startCursor
				endCursor
			}
			totalCount
		}
	}
`;
