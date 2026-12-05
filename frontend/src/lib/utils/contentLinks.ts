/**
 * The Library page: the shared content library for all Perspectize members.
 * `/` sends signed-in visitors here (see src/routes/+page.svelte), so links
 * from before the rename (when this page was "Activity" at `/`) keep working.
 */
export const LIBRARY_PATH = '/content-library';

/**
 * Deep link to a content item's details on the Library page. The page reads
 * `?open=<id>`, opens the details modal for that item (fetching it by ID when
 * it isn't in the loaded rows), then strips the param so it doesn't stick.
 */
export const OPEN_CONTENT_PARAM = 'open';

export function libraryContentHref(contentId: string): string {
	return `${LIBRARY_PATH}?${OPEN_CONTENT_PARAM}=${encodeURIComponent(contentId)}`;
}

/** The fields a YouTube channel link needs from a content row. */
export interface YouTubeChannelRow {
	contentType: string;
	channelId?: string | null;
	channelTitle?: string | null;
}

/**
 * Link target for a row's channel: the YouTube channel page, for YouTube rows
 * that have both a channel ID and a channel title to show. Null otherwise, so
 * the caller renders plain text. Rows stored before a refresh have no channel ID.
 */
export function youtubeChannelHref(row: YouTubeChannelRow): string | null {
	if (row.contentType !== 'YOUTUBE_VIDEO' || !row.channelId || !row.channelTitle) return null;
	return `https://www.youtube.com/channel/${encodeURIComponent(row.channelId)}`;
}

/**
 * Deep link to the perspective editor for a content item on the Library page. The page reads
 * `?perspective=<id>` (LibraryPerspectiveDeepLink), opens the editor, then strips the param.
 */
export const ADD_PERSPECTIVE_PARAM = 'perspective';

export function libraryPerspectiveHref(contentId: string): string {
	return `${LIBRARY_PATH}?${ADD_PERSPECTIVE_PARAM}=${encodeURIComponent(contentId)}`;
}
