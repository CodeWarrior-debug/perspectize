import { describe, it, expect } from 'vitest';
import { channelCellRenderer } from '#lib/utils/channelCellRenderer.js';
import { youtubeChannelHref } from '#lib/utils/contentLinks.js';
import { libraryFragmentsByName } from '#lib/utils/libraryColumns/index.js';
import { GET_CONTENT_DETAILS } from '#lib/queries/content/detailsQuery.js';

const YOUTUBE = 'YOUTUBE_VIDEO';
const CHANNEL_ID = 'UC1234567890abcdefGHIJ';

function render(data: { contentType: string; channelId?: string | null; channelTitle: string | null }) {
	const out = channelCellRenderer({ value: data.channelTitle, data });
	if (typeof out === 'string') return { text: out, link: null as HTMLAnchorElement | null };
	return { text: out.textContent ?? '', link: out.querySelector('a') };
}

describe('youtubeChannelHref', () => {
	it('links a YouTube row with a channel ID and title to the channel page', () => {
		expect(youtubeChannelHref({ contentType: YOUTUBE, channelId: CHANNEL_ID, channelTitle: 'Chan' })).toBe(
			`https://www.youtube.com/channel/${CHANNEL_ID}`,
		);
	});

	it('returns null for a null or empty channel ID (rows stored before a refresh)', () => {
		expect(youtubeChannelHref({ contentType: YOUTUBE, channelId: null, channelTitle: 'Chan' })).toBeNull();
		expect(youtubeChannelHref({ contentType: YOUTUBE, channelId: '', channelTitle: 'Chan' })).toBeNull();
	});

	it('returns null for a non-YouTube row even when it carries a channel ID', () => {
		expect(youtubeChannelHref({ contentType: 'MOVIE', channelId: CHANNEL_ID, channelTitle: 'Chan' })).toBeNull();
	});

	it('returns null when there is no channel title to show as the link text', () => {
		expect(youtubeChannelHref({ contentType: YOUTUBE, channelId: CHANNEL_ID, channelTitle: null })).toBeNull();
	});

	it('encodes the channel ID in the path', () => {
		expect(youtubeChannelHref({ contentType: YOUTUBE, channelId: 'UC a/b', channelTitle: 'Chan' })).toBe(
			'https://www.youtube.com/channel/UC%20a%2Fb',
		);
	});
});

describe('channelCellRenderer', () => {
	it('renders a link to the channel in a new tab for a YouTube row with a channel ID', () => {
		const { text, link } = render({ contentType: YOUTUBE, channelId: CHANNEL_ID, channelTitle: 'Chan' });
		expect(text).toBe('Chan');
		expect(link).not.toBeNull();
		expect(link?.getAttribute('href')).toBe(`https://www.youtube.com/channel/${CHANNEL_ID}`);
		expect(link?.getAttribute('target')).toBe('_blank');
		expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
		expect(link?.textContent).toBe('Chan');
	});

	it('renders plain text, with no link, when the channel ID is null', () => {
		const { text, link } = render({ contentType: YOUTUBE, channelId: null, channelTitle: 'Chan' });
		expect(text).toBe('Chan');
		expect(link).toBeNull();
	});

	it('renders plain text, with no link, for a non-YouTube row', () => {
		const { text, link } = render({ contentType: 'BOOK', channelId: CHANNEL_ID, channelTitle: 'Chan' });
		expect(text).toBe('Chan');
		expect(link).toBeNull();
	});

	it('renders nothing for a missing channel title, rather than a zero or a link', () => {
		expect(
			channelCellRenderer({ value: null, data: { contentType: YOUTUBE, channelId: CHANNEL_ID, channelTitle: null } }),
		).toBe('');
	});
});

describe('channel ID in the content queries', () => {
	it('a Library list fragment selects channelId', () => {
		expect([...libraryFragmentsByName().values()].flatMap((f) => f.fields)).toContain('channelId');
	});

	it('GET_CONTENT_DETAILS selects channelId', () => {
		expect(GET_CONTENT_DETAILS).toMatch(/\bchannelId\b/);
	});
});
