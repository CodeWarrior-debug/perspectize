/**
 * Each Library column declares the GraphQL fields it reads (`column.data`) on top of the
 * Library base (`LIBRARY_BASE`). These tests prove the declarations against the code: every
 * fragment validates against the backend schema, and every column reads exactly the fields its
 * fragment and the base select, no more (a read outside them throws) and no less (a declared
 * field no fixture row reads fails).
 */
import { describe, expect, it } from 'vitest';
import { buildTableQuery, type ColumnFragment, type TableQueryShape } from '#lib/queries/fieldSelection/index.js';
import type { ContentItem } from '#lib/queries/content/index.js';
import { LIBRARY_COLUMNS, libraryFragmentsByName, type LibraryColumn } from '#lib/utils/libraryColumns/index.js';
import { LIBRARY_BASE } from '#lib/utils/libraryColumns/base.js';
import { itemColumn, perspectizeColumn } from '#lib/utils/libraryColumns/columnsGeneral.js';
import { resolveSpec, type CellCtx } from '#lib/utils/tooltipSpec.js';
import { schemaTypeFieldNames, validateAgainstSchema } from '../../helpers/schemaValidation';

// validateAgainstSchema reads backend/*.graphql, outside frontend/, so this folder is
// excluded from the Stryker sandbox run (vitest.config.stryker.ts).

/**
 * The row fields the Library list selects today: base and column fragments together must select
 * exactly these (a snapshot, so a field added or dropped is a deliberate change).
 */
const TODAY_ROW_FIELDS: readonly string[] = [
	'id',
	'name',
	'addedByUserID',
	'url',
	'contentType',
	'verseStartID',
	'verseEndID',
	'displayTitle',
	'length',
	'lengthUnits',
	'lengthDisplay',
	'viewCount',
	'likeCount',
	'channelTitle',
	'channelId',
	'publishedAt',
	'tags',
	'description',
	'movie',
	'customFields',
	'book',
	'webPage',
	'primaryCategory',
	'createdAt',
	'updatedAt',
];

/**
 * Every Content field a row could select: the proxy's universe. `response` is exempt: the Item
 * renderer and the movie and book helpers fall back to it when `movie`/`book` is absent, and list
 * rows never select it, so reading it is harmless and always yields undefined.
 */
const UNIVERSE: ReadonlySet<string> = new Set(schemaTypeFieldNames('Content').filter((f) => f !== 'response'));

// The Library list's variables and root call, verbatim, so every variable is used (NoUnusedVariables).
const TEST_SHAPE_PARTS = {
	variableDefs:
		'($first: Int, $after: String, $sortBy: ContentSortBy = UPDATED_AT, $sortOrder: SortOrder = DESC, $sorts: [ContentSortInput!], $filter: ContentFilter, $includeTotalCount: Boolean = true)',
	rootCall:
		'content(first: $first, after: $after, sortBy: $sortBy, sortOrder: $sortOrder, sorts: $sorts, filter: $filter, includeTotalCount: $includeTotalCount)',
	pageSelection: 'pageInfo { hasNextPage hasPreviousPage startCursor endCursor } totalCount',
	base: LIBRARY_BASE,
};

/** A query of the base plus the given fragments. The memo is module-global, so each call names its own operation. */
function testQuery(operationName: string, fragments: readonly ColumnFragment[]): string {
	const shape: TableQueryShape = { operationName, ...TEST_SHAPE_PARTS };
	return buildTableQuery(shape, fragments).query;
}

const withData = LIBRARY_COLUMNS.filter((c): c is LibraryColumn & { data: ColumnFragment } => !!c.data);

// ---------------------------------------------------------------------------
// Fixtures: one full row per content type, every field the list selects today set
// ---------------------------------------------------------------------------

const COMMON = {
	addedByUserID: '7',
	// Client-side only: ContentLibrary fills it from the users list (not a GraphQL field).
	addedByUsername: 'alice',
	displayTitle: null,
	verseStartID: null,
	verseEndID: null,
	length: null,
	lengthUnits: null,
	lengthDisplay: null,
	viewCount: null,
	likeCount: null,
	channelTitle: null,
	channelId: null,
	publishedAt: null,
	tags: null,
	description: 'A description',
	movie: null,
	customFields: null,
	book: null,
	webPage: null,
	primaryCategory: {
		id: '3',
		wikidataQid: 'Q11424',
		label: 'Film',
		description: 'A motion picture',
		entityType: 'CONCEPT',
		wikipediaUrl: 'https://en.wikipedia.org/wiki/Film',
	},
	createdAt: '2026-01-02T12:00:00Z',
	updatedAt: '2026-02-03T12:00:00Z',
};

const FIXTURES: Record<string, Record<string, unknown>> = {
	YOUTUBE_VIDEO: {
		...COMMON,
		id: '1',
		name: 'A video',
		url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
		contentType: 'YOUTUBE_VIDEO',
		length: 213,
		lengthUnits: 'seconds',
		lengthDisplay: { source: 'YOUTUBE', precision: 'SECONDS' },
		viewCount: 1000,
		likeCount: 50,
		channelTitle: 'A channel',
		channelId: 'UC123',
		publishedAt: '2020-05-06T12:00:00Z',
		tags: ['music', 'pop'],
	},
	MOVIE: {
		...COMMON,
		id: '2',
		name: 'Inception',
		url: 'https://www.themoviedb.org/movie/27205',
		contentType: 'MOVIE',
		length: 8880,
		lengthUnits: 'seconds',
		lengthDisplay: { source: 'TMDB', precision: 'MINUTES' },
		publishedAt: '2010-07-16T12:00:00Z',
		movie: {
			tmdbId: 27205,
			overview: 'A thief who steals secrets.',
			releaseDate: '2010-07-16',
			year: 2010,
			genres: ['Action', 'Science Fiction'],
			certification: 'PG-13',
			runtimeMinutes: 148,
			budget: 160000000,
			revenue: 836800000,
			voteAverage: 8.4,
			voteCount: 35000,
			posterPath: '/poster.jpg',
			keywords: ['dream', 'heist'],
			cast: [{ id: 6193, name: 'Leonardo DiCaprio', character: 'Cobb', order: 0 }],
			directors: [{ id: 525, name: 'Christopher Nolan' }],
			collection: { id: 1, name: 'A collection' },
		},
	},
	BOOK: {
		...COMMON,
		id: '3',
		name: 'Dune',
		url: 'https://openlibrary.org/works/OL893415W',
		contentType: 'BOOK',
		book: {
			workKey: '/works/OL893415W',
			title: 'Dune',
			authors: [{ name: 'Frank Herbert', key: '/authors/OL79034A' }],
			coverId: 11481354,
			firstPublishYear: 1965,
			pageCountMedian: 604,
			subjects: ['Science fiction'],
			ratingsAverage: 4.2,
			ratingsCount: 900,
			editionCount: 120,
			wantToReadCount: 5000,
			currentlyReadingCount: 300,
			alreadyReadCount: 2000,
			readingLogCount: 7300,
		},
	},
	WEB_PAGE: {
		...COMMON,
		id: '4',
		name: 'An article',
		url: 'https://example.com/article',
		contentType: 'WEB_PAGE',
		webPage: {
			siteName: 'Example',
			domain: 'example.com',
			imageUrl: 'https://example.com/og.png',
			faviconUrl: 'https://example.com/favicon.ico',
			publishedAt: '2025-03-04T12:00:00Z',
			author: 'Jane Doe',
			webPageRoles: ['BLOG_POST'],
			labels: ['news', 'tech'],
		},
	},
	WEBSITE: {
		...COMMON,
		id: '5',
		name: 'Example site',
		url: 'https://example.com',
		contentType: 'WEBSITE',
	},
	CLAIM: {
		...COMMON,
		id: '6',
		name: 'A claim',
		url: null,
		contentType: 'CLAIM',
		customFields: { effectiveDate: '2026-01-01', evaluateBy: '2027-01-01' },
	},
	BIBLE_PASSAGE: {
		...COMMON,
		id: '8',
		name: 'John 3:16',
		url: 'https://www.biblegateway.com/passage/?search=John+3%3A16',
		contentType: 'BIBLE_PASSAGE',
		displayTitle: 'For God so loved',
		verseStartID: 26003016,
		verseEndID: 26003016,
	},
};

describe('fixtures', () => {
	it('set every row field the list selects today, on every content type', () => {
		for (const [type, row] of Object.entries(FIXTURES)) {
			for (const field of TODAY_ROW_FIELDS) expect(row, `${type}.${field}`).toHaveProperty(field);
		}
	});
});

// ---------------------------------------------------------------------------
// Recording proxy and the column harness
// ---------------------------------------------------------------------------

/**
 * A row that allows only `allowed` of the Content fields: reading any other of them throws, as the
 * field would be missing from the fetched row. Keys that are not Content fields (the client-filled
 * `addedByUsername`) and the exempt `response` read through to the fixture.
 */
function recordingRow(fixture: Record<string, unknown>, allowed: ReadonlySet<string>, reads: Set<string>) {
	return new Proxy(fixture, {
		get(target, key, receiver) {
			if (typeof key === 'string' && UNIVERSE.has(key)) {
				if (!allowed.has(key)) throw new Error(`read unselected field "${key}"`);
				reads.add(key);
			}
			return Reflect.get(target, key, receiver);
		},
	}) as unknown as ContentItem;
}

type AnyFn = (...args: unknown[]) => unknown;
const fn = (f: unknown): AnyFn | null => (typeof f === 'function' ? (f as AnyFn) : null);

/** Runs everything a column can read from a row, the way AG Grid and the Library call it. */
function exerciseColumn(col: LibraryColumn, row: ContentItem): void {
	const context = {
		perspectivesByContentId: new Map([[String(row.id), { quality: 70, importance: 50, agreement: 30 }]]),
		onOpenDetails: () => {},
	};
	const node = { data: row };
	const base = { data: row, node, colDef: col.grid, context };
	const g = col.grid;

	const getter = fn(g.valueGetter);
	const value = getter
		? getter(base)
		: typeof g.field === 'string'
			? (row as unknown as Record<string, unknown>)[g.field]
			: undefined;
	const formatter = fn(g.valueFormatter);
	const valueFormatted = formatter ? formatter({ ...base, value }) : null;
	fn(g.filterValueGetter)?.(base);
	fn(g.cellRenderer)?.({ ...base, value, valueFormatted });
	fn(g.cellClass)?.({ ...base, value });
	fn(g.tooltipValueGetter)?.({ ...base, value });
	fn(g.comparator)?.(value, value, node, node, false);

	if (col.sort) col.sort.client?.(row);
	col.filter?.client?.(row);
	col.exportText?.(row);

	const spec = resolveSpec(col.tooltip);
	if (spec) {
		const ctx: CellCtx = { value, valueFormatted: valueFormatted as string | null, data: row };
		spec.text?.(ctx);
		spec.copyValue?.(ctx);
		spec.items?.(ctx);
		spec.itemCopyValues?.(ctx);
	}
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('schema', () => {
	it('validates the base alone', () => {
		expect(validateAgainstSchema(testQuery('LibFragTest_base', []))).toEqual([]);
	});

	it('validates every column fragment', () => {
		for (const col of withData) {
			expect(validateAgainstSchema(testQuery(`LibFragTest_${col.colId}`, [col.data])), col.colId).toEqual([]);
		}
	});

	it('validates the query of every fragment at once', () => {
		expect(
			validateAgainstSchema(
				testQuery(
					'LibFragTest_all',
					withData.map((c) => c.data),
				),
			),
		).toEqual([]);
	});

	it('the base and the fragments together select exactly the row fields the list selects today', () => {
		const union = new Set([...LIBRARY_BASE.fields, ...withData.flatMap((c) => c.data.fields)]);
		expect([...union].sort()).toEqual([...TODAY_ROW_FIELDS].sort());
	});
});

describe('fragment names and fields', () => {
	it('names the base LibBase on Content', () => {
		expect(LIBRARY_BASE.name).toBe('LibBase');
		expect(LIBRARY_BASE.onType).toBe('Content');
	});

	it('names each column fragment LibCol_<colId>, on Content', () => {
		for (const col of withData) {
			expect(col.data.name, col.colId).toBe(`LibCol_${col.colId}`);
			expect(col.data.onType, col.colId).toBe('Content');
		}
	});

	it('repeats no base field in a column fragment', () => {
		const baseFields = new Set(LIBRARY_BASE.fields);
		for (const col of withData) {
			expect(
				col.data.fields.filter((f) => baseFields.has(f)),
				col.colId,
			).toEqual([]);
		}
	});

	it('gives no two columns the same fragment name', () => {
		const names = withData.map((c) => c.data.name);
		expect(new Set(names).size).toBe(names.length);
	});

	it('libraryFragmentsByName holds the base and every column fragment, by name', () => {
		const byName = libraryFragmentsByName();
		expect(byName.get('LibBase')).toBe(LIBRARY_BASE);
		for (const col of withData) expect(byName.get(col.data.name), col.colId).toBe(col.data);
		expect(byName.size).toBe(withData.length + 1);
	});
});

describe('coverage: each column reads exactly its base and fragment fields', () => {
	for (const col of LIBRARY_COLUMNS) {
		it(col.colId, () => {
			const allowed = new Set([...LIBRARY_BASE.fields, ...(col.data?.fields ?? [])]);
			const read = new Set<string>();
			for (const [type, fixture] of Object.entries(FIXTURES)) {
				const reads = new Set<string>();
				expect(() => exerciseColumn(col, recordingRow(fixture, allowed, reads)), type).not.toThrow();
				for (const f of reads) read.add(f);
			}
			const unread = (col.data?.fields ?? []).filter((f) => !read.has(f));
			expect(unread, 'declared but never read').toEqual([]);
		});
	}
});

describe('base-only rows (a column added before its fields arrive)', () => {
	const baseOnly = (fixture: Record<string, unknown>) =>
		Object.fromEntries(
			Object.entries(fixture).filter(([k]) => !UNIVERSE.has(k) || LIBRARY_BASE.fields.includes(k)),
		) as unknown as ContentItem;
	const context = { perspectivesByContentId: new Map(), onOpenDetails: () => {} };

	it('renders the Item and Perspectize cells', () => {
		for (const [type, fixture] of Object.entries(FIXTURES)) {
			const data = baseOnly(fixture);
			for (const col of [itemColumn, perspectizeColumn]) {
				const renderer = fn(col.grid.cellRenderer)!;
				expect(() => renderer({ data, context }), `${col.colId} ${type}`).not.toThrow();
			}
		}
	});

	it("runs every column's valueGetter", () => {
		for (const [type, fixture] of Object.entries(FIXTURES)) {
			const data = baseOnly(fixture);
			for (const col of LIBRARY_COLUMNS) {
				const getter = fn(col.grid.valueGetter);
				if (!getter) continue;
				expect(() => getter({ data, node: { data }, colDef: col.grid, context }), `${col.colId} ${type}`).not.toThrow();
			}
		}
	});
});
