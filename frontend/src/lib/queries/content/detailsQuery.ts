import { gql } from 'graphql-request';

// Every field a Library list row can select, so the details modal can render an item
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
			sourceDataExpired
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
			webPage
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
