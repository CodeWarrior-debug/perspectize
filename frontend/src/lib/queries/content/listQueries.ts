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

// Compare page's "choose something to compare" picker: filters server-side to
// content with 2+ perspectives the viewer can read (minPerspectiveCount) and
// shows each row's visiblePerspectiveCount. A separate query from LIST_CONTENT
// (see the cost comment on GET_CONTENT_AGGREGATES below) — capped at a modest
// `first` so the added per-row dataloader cost stays bounded to this one
// picker fetch, not every Activity grid page load.
export interface ComparePickerContentItem {
	id: string;
	name: string;
	contentType: string;
	channelTitle: string | null;
	url: string | null;
	// Perspectives the viewer can read (public + their own). perspectiveCount
	// also counts other people's private ones, so it can read higher than the
	// Compare page can show.
	visiblePerspectiveCount: number | null;
}

export interface ListComparableContentResponse {
	content: {
		items: ComparePickerContentItem[];
	};
}

export const LIST_COMPARABLE_CONTENT = gql`
	query ListComparableContent($first: Int = 40, $filter: ContentFilter) {
		content(first: $first, sortBy: UPDATED_AT, sortOrder: DESC, filter: $filter, includeTotalCount: false) {
			items {
				id
				name
				contentType
				channelTitle
				url
				visiblePerspectiveCount
			}
		}
	}
`;

export interface ContentPickerItem {
	id: string;
	name: string;
	contentType: string;
	channelTitle: string | null;
}

export interface ContentPickerResponse {
	content: {
		items: ContentPickerItem[];
	};
}

/** Search-as-you-type item picker (Plan's Add Todo dialog): just enough to show and choose a row. */
export const LIST_CONTENT_PICKER = gql`
	query ListContentPicker($first: Int = 20, $filter: ContentFilter) {
		content(first: $first, sortBy: UPDATED_AT, sortOrder: DESC, filter: $filter, includeTotalCount: false) {
			items {
				id
				name
				contentType
				channelTitle
			}
		}
	}
`;
