/**
 * The fields every Library row is fetched with, whatever columns are on screen: what the pinned
 * Perspectize and Item columns, the row chrome and the mobile card list read. The card list sits
 * in the base because card mode switches at a width breakpoint, and a resize must never fetch.
 * Each other column adds its own fragment (`LibraryColumn.data`).
 */
import { columnFragment } from '#lib/queries/fieldSelection/index.js';

export const LIBRARY_BASE = columnFragment(`
	fragment LibBase on Content {
		id
		name
		addedByUserID
		url
		contentType
		displayTitle
		verseStartID
		verseEndID
		movie
		book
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
		webPage
		primaryCategory {
			id
			wikidataQid
			label
			description
			entityType
			wikipediaUrl
		}
	}
`);
