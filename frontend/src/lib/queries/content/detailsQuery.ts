import { gql } from 'graphql-request';

// Same fields as a LIST_CONTENT row, so the details modal can render an item
// that isn't in the currently loaded Activity page (deep link via `?open=<id>`).
export const GET_CONTENT_DETAILS = gql`
	query GetContentDetails($id: ID!) {
		contentByID(id: $id) {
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
			channelId
			publishedAt
			tags
			description
			response
			movie
			customFields
			book
			parentContentID
			parentContent {
				id
				name
				url
			}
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
	}
`;
