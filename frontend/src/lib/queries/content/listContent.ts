import { gql } from 'graphql-request';

/**
 * The Activity list. Viewer-free: it selects no per-viewer field, so the route prefetch
 * (routes/content-library/+page.ts) can fill it anonymously. The viewer's plan todos come from
 * myTodosByContent (queries/userTodos/myTodosByContent.ts), keyed per content row.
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
