import { describe, it, expect, vi, beforeEach } from 'vitest';

const GEN_1_1_3 = { bookId: 1, startChapter: 1, startVerse: 1, endChapter: 1, endVerse: 3 };
const JOHN_3 = { bookId: 43, startChapter: 3, startVerse: 1, endChapter: 3, endVerse: 36 };
const { parseReference } = vi.hoisted(() => ({ parseReference: vi.fn() }));

// The real parser (plan C1) lives on another branch; detection is tested against a table-driven fake.
vi.mock('#lib/utils/passageParserAdapter.js', () => ({ parseReference }));

import {
	detectContentType,
	detectContentCandidates,
	isWebsiteRootInput,
	websiteRootUrl,
} from '#lib/utils/detectContentType.js';

const fakeRefs: Record<string, unknown> = {
	'Genesis 1:1-3': GEN_1_1_3,
	'Gen 1:1-3': GEN_1_1_3,
	'John 3': JOHN_3,
};

beforeEach(() => {
	parseReference.mockReset();
	parseReference.mockImplementation((s: string) => fakeRefs[s] ?? null);
});

describe('detectContentType', () => {
	const yt = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
	const bg = 'https://www.biblegateway.com/passage/?search=Genesis+1%3A1-3&version=NIV';
	const gw = { type: 'BIBLE_PASSAGE', range: GEN_1_1_3, source: 'biblegateway' };
	const txt = (range: unknown) => ({ type: 'BIBLE_PASSAGE', range, source: 'text' });
	const webPage = (url: string) => ({ type: 'WEB_PAGE', url });
	const website = (url: string) => ({ type: 'WEBSITE', url });
	const cases: Array<[string, string, unknown]> = [
		['youtube watch url', yt, { type: 'YOUTUBE_VIDEO', url: yt }],
		['youtube url with surrounding whitespace', `  ${yt}  `, { type: 'YOUTUBE_VIDEO', url: yt }],
		['youtu.be short url', 'https://youtu.be/abc123', { type: 'YOUTUBE_VIDEO', url: 'https://youtu.be/abc123' }],
		[
			'tmdb movie url',
			'https://www.themoviedb.org/movie/603-the-matrix',
			{ type: 'MOVIE', url: 'https://www.themoviedb.org/movie/603-the-matrix' },
		],
		[
			'tmdb movie url with padding',
			'  https://www.themoviedb.org/movie/603  ',
			{ type: 'MOVIE', url: 'https://www.themoviedb.org/movie/603' },
		],
		[
			'imdb title url',
			'https://www.imdb.com/title/tt0133093/',
			{ type: 'MOVIE', url: 'https://www.imdb.com/title/tt0133093/' },
		],
		['bare imdb id is accepted silently', 'tt0133093', { type: 'MOVIE', url: 'tt0133093' }],
		[
			'open library work url is a book',
			'https://openlibrary.org/works/OL23166W',
			{ type: 'BOOK', url: 'https://openlibrary.org/works/OL23166W' },
		],
		[
			'open library edition url is a book',
			'https://openlibrary.org/books/OL7353617M/Some_title',
			{ type: 'BOOK', url: 'https://openlibrary.org/books/OL7353617M/Some_title' },
		],
		[
			'open library author page is not a book, so it is a webpage',
			'https://openlibrary.org/authors/OL23919A',
			{ type: 'WEB_PAGE', url: 'https://openlibrary.org/authors/OL23919A' },
		],
		['arxiv article is a webpage', 'https://arxiv.org/abs/1706.03762', webPage('https://arxiv.org/abs/1706.03762')],
		['plain http page is a webpage', '  http://example.com/a  ', webPage('http://example.com/a')],
		['root .com url without slash is a website', 'https://example.com', website('https://example.com')],
		['root .org url with trailing slash is a website', 'https://www.example.org/', website('https://www.example.org/')],
		[
			'root subdomain url with padding is a website',
			'  https://blog.example.co.uk  ',
			website('https://blog.example.co.uk'),
		],
		['root url with fragment is a website', 'https://example.com/#top', website('https://example.com/#top')],
		[
			'root url with tracking params only is a website',
			'https://example.com/?utm_source=x&fbclid=y&gclid=z',
			website('https://example.com/?utm_source=x&fbclid=y&gclid=z'),
		],
		['root url with real query param is a webpage', 'https://example.com/?p=12', webPage('https://example.com/?p=12')],
		[
			'root url with non-tracking and tracking params is a webpage',
			'https://example.com/?utm_source=x&p=12',
			webPage('https://example.com/?utm_source=x&p=12'),
		],
		['youtube root url is claimed, not a website', 'https://www.youtube.com/', { type: null }],
		['tmdb root url is claimed, not a website', 'https://www.themoviedb.org/', { type: null }],
		['imdb root url is claimed, not a website', 'https://www.imdb.com', { type: null }],
		['bible gateway root url is claimed, not a website', 'https://www.biblegateway.com/', { type: null }],
		['youtube channel page is not a webpage', 'https://www.youtube.com/@someone', { type: null }],
		['tmdb tv url is not a movie', 'https://www.themoviedb.org/tv/1399', { type: null }],
		['bible gateway url', bg, gw],
		[
			'bible gateway url, abbreviated book, different version',
			'https://www.biblegateway.com/passage/?search=Gen+1:1-3&version=ESV',
			gw,
		],
		['bible gateway apex host', 'https://biblegateway.com/passage/?search=Genesis+1%3A1-3', gw],
		['typed reference', 'Genesis 1:1-3', txt(GEN_1_1_3)],
		['typed reference with padding', '  Genesis 1:1-3 ', txt(GEN_1_1_3)],
		['chapter-only reference is a valid passage', 'John 3', txt(JOHN_3)],
		['multi-word free text is no match', 'Love one another', { type: null }],
		['reference embedded in a sentence is no match', 'John 3:16 is my favorite verse', { type: null }],
		['free text is trimmed and still no match', '  Grace is unearned ', { type: null }],
		['empty', '', { type: null }],
		['whitespace only', '   ', { type: null }],
		['single bare word is not guessed', 'grace', { type: null }],
		[
			'non-bible-gateway url with a passage-looking query is a webpage',
			'https://example.com/passage/?search=Genesis+1%3A1-3',
			webPage('https://example.com/passage/?search=Genesis+1%3A1-3'),
		],
		[
			'bible gateway lookalike host is a webpage',
			'https://evilbiblegateway.com/passage/?search=Genesis+1%3A1-3',
			webPage('https://evilbiblegateway.com/passage/?search=Genesis+1%3A1-3'),
		],
		[
			'bible gateway url without search is claimed, not a webpage',
			'https://www.biblegateway.com/versions/',
			{ type: null },
		],
		[
			'bible gateway url with unparseable search is claimed, not a webpage',
			'https://www.biblegateway.com/passage/?search=love',
			{ type: null },
		],
		[
			'non-youtube url is a webpage, not a claim',
			'https://example.com/some-article',
			webPage('https://example.com/some-article'),
		],
		['ftp url is not a webpage', 'ftp://example.com/file.pdf', { type: null }],
		['bare host', 'example.com', { type: null }],
		['scheme-less youtube-like text', 'youtube.com/watch?v=abc', { type: null }],
	];

	it.each(cases)('%s', (_name, input, expected) => {
		expect(detectContentType(input)).toEqual(expected);
	});

	it('youtube takes precedence and never consults the reference parser', () => {
		detectContentType(yt);
		expect(parseReference).not.toHaveBeenCalled();
	});

	it('a youtube URL that also has a bible-looking query stays youtube', () => {
		expect(detectContentType('https://www.youtube.com/watch?v=abc&search=Genesis+1:1').type).toBe('YOUTUBE_VIDEO');
	});

	it('a bible gateway url passes only the decoded search text to the parser', () => {
		detectContentType(bg);
		expect(parseReference).toHaveBeenCalledWith('Genesis 1:1-3');
	});

	it('passage results carry a range and never the pasted url', () => {
		expect(JSON.stringify(detectContentType(bg))).not.toContain('biblegateway.com');
	});
});

describe('detectContentCandidates', () => {
	it('returns at most one candidate today and an empty list for unknown', () => {
		expect(detectContentCandidates('Genesis 1:1-3')).toHaveLength(1);
		expect(detectContentCandidates('grace')).toEqual([]);
	});
});

describe('websiteRootUrl and isWebsiteRootInput', () => {
	it('extracts the site root for any http(s) url and preserves non-default ports', () => {
		expect(websiteRootUrl('https://www.example.com/blog/post?a=1#top')).toBe('https://www.example.com/');
		expect(websiteRootUrl('http://example.com:8080/a')).toBe('http://example.com:8080/');
		expect(websiteRootUrl('https://example.com:443/a')).toBe('https://example.com/');
	});

	it('returns null for non-http(s) inputs', () => {
		expect(websiteRootUrl('example.com')).toBeNull();
		expect(websiteRootUrl('ftp://example.com/')).toBeNull();
		expect(websiteRootUrl('grace')).toBeNull();
	});

	it('recognises root URLs and rejects subpages or real queries', () => {
		expect(isWebsiteRootInput('https://example.com')).toBe(true);
		expect(isWebsiteRootInput('https://example.com///')).toBe(true);
		expect(isWebsiteRootInput('https://example.com/?utm_medium=social')).toBe(true);
		expect(isWebsiteRootInput('https://example.com/about')).toBe(false);
		expect(isWebsiteRootInput('https://example.com/?p=1')).toBe(false);
		expect(isWebsiteRootInput('example.com')).toBe(false);
	});
});
