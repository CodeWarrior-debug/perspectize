/**
 * Cache behaviour of the five add hooks (useAddVideo, useAddBook, useAddMovie,
 * useAddPassage, useCreateWebPage) against a REAL QueryClient.
 *
 * The hooks are called for real; only createMutation/useQueryClient are
 * swapped so the test can grab each mutation's options and run onSuccess.
 * Each test reads the cache back, so an eviction that matches no entry fails.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryObserver, type QueryClient } from '@tanstack/svelte-query';
import { queryKeys } from '#lib/queries/keys.js';
import { useAddVideo } from '#lib/queries/content/useAddVideo.js';
import { useAddBook } from '#lib/queries/content/useAddBook.js';
import { useAddMovie } from '#lib/queries/content/useAddMovie.js';
import { useAddPassage } from '#lib/queries/content/useAddPassage.js';
import { useCreateWebPage } from '#lib/queries/content/useCreateWebPage.js';
import { useCreateWebsite } from '#lib/queries/content/useCreateWebsite.js';
import { evictAfterContentCreated, isLibraryListKey } from '#lib/queries/content/contentCreatedEviction.js';
import { CREATE_CONTENT_FROM_YOUTUBE, libraryListRequest } from '#lib/queries/content/index.js';
import { parseGridParams } from '#lib/utils/gridUrlState.js';
import { LIBRARY_BASE } from '#lib/utils/libraryColumns/base.js';
import { Kind, parse, type FieldNode, type OperationDefinitionNode } from 'graphql';
import { countingFetch, makeClient, seed, invalidationOutcome } from '../helpers/queryBudget';

let client: QueryClient;
let captured: any;

vi.mock('@tanstack/svelte-query', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@tanstack/svelte-query')>();
	return {
		...actual,
		createMutation: vi.fn((optionsFn: () => any) => {
			captured = optionsFn();
			return { mutate: vi.fn(), isPending: false };
		}),
		useQueryClient: () => client,
	};
});

vi.mock('svelte-sonner', () => ({
	toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

vi.mock('#lib/utils/toast.js', () => ({
	silentToast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

vi.mock('#lib/queries/client.js', () => ({
	graphqlRequest: vi.fn(),
}));

/** A new video as CREATE_CONTENT_FROM_YOUTUBE returns it: the Library base plus the video's extras. */
const newRow = {
	id: '900',
	name: 'New row',
	addedByUserID: 4,
	url: 'https://www.youtube.com/watch?v=abc',
	contentType: 'YOUTUBE_VIDEO',
	displayTitle: null,
	verseStartID: null,
	verseEndID: null,
	movie: null,
	book: null,
	length: 300,
	lengthUnits: 'seconds',
	lengthDisplay: { source: 'youtube', precision: 'exact' },
	viewCount: 10,
	sourceDataExpired: false,
	likeCount: 2,
	channelTitle: 'A channel',
	channelId: 'UC1',
	webPage: null,
	primaryCategory: null,
	publishedAt: '2026-01-01T12:00:00Z',
	tags: ['x'],
	description: 'About it',
	createdAt: '2026-12-05T12:00:00Z',
	updatedAt: '2026-12-05T12:00:00Z',
} as any;
const existingRow = { id: '1', name: 'Old row' } as any;

const libraryList = queryKeys.content.list({ sortBy: 'UPDATED_AT', first: 50 } as any);
const claims = queryKeys.content.claimList();
const itemPicker = queryKeys.content.itemPicker('', []);
const comparePicker = queryKeys.content.comparePicker('');
const discoverLibrary = queryKeys.content.discoverLibrary();
const detail = queryKeys.content.detail('1');
const allKeys = [libraryList, claims, itemPicker, comparePicker, discoverLibrary, detail];

/** Every key an add hook may touch, plus a detail key it must leave alone. */
function seedCache() {
	seed(client, libraryList, { content: { items: [existingRow], totalCount: 1, pageInfo: {} } });
	// The claims list caches a bare ClaimRow[], not a { content: { items } } envelope.
	seed(client, claims, [{ id: 'c1' }]);
	seed(client, itemPicker, { content: { items: [existingRow] } });
	seed(client, comparePicker, { content: { items: [existingRow] } });
	seed(client, discoverLibrary, { content: { items: [existingRow] } });
	seed(client, detail, { id: '1' });
}

/** Runs the onSuccess of the hook named by `make`, against the seeded client. */
function runOnSuccess(make: (o?: { quiet: boolean }) => unknown, data: unknown, quiet = false) {
	make(quiet ? { quiet: true } : undefined);
	captured.onSuccess(data);
}

const libraryItems = () => (client.getQueryData(libraryList) as any).content.items as unknown[];

describe('content-created eviction', () => {
	beforeEach(() => {
		client = makeClient();
		captured = undefined;
		seedCache();
	});

	describe('library list key', () => {
		it('matches only the library list, not the claims or picker keys', () => {
			expect(isLibraryListKey(libraryList)).toBe(true);
			expect(isLibraryListKey(claims)).toBe(false);
			expect(isLibraryListKey(itemPicker)).toBe(false);
			expect(isLibraryListKey(comparePicker)).toBe(false);
			expect(isLibraryListKey(discoverLibrary)).toBe(false);
			expect(isLibraryListKey(detail)).toBe(false);
		});
	});

	describe('list field sets', () => {
		const withTags = queryKeys.content.list({ first: 50, fields: 'LibCol_channel,LibCol_tags' });
		const baseOnlyRow = () => Object.fromEntries(LIBRARY_BASE.fields.map((f) => [f, newRow[f]])) as any;

		it('a list key with no fields entry selects the base only: a base-only row goes in', () => {
			seed(client, withTags, { content: { items: [existingRow], totalCount: 1, pageInfo: {} } });
			evictAfterContentCreated(client, baseOnlyRow());

			expect(libraryItems()).toEqual([baseOnlyRow(), existingRow]);
			// The fragments' fields (channelId, tags) are missing, so that list refetches instead.
			expect((client.getQueryData(withTags) as any).content.items).toEqual([existingRow]);
			expect(invalidationOutcome(client, [withTags]).invalidated).toEqual([withTags]);
		});

		it("a list key's fragments add their fields: a row with them goes in", () => {
			seed(client, withTags, { content: { items: [existingRow], totalCount: 1, pageInfo: {} } });
			const row = { ...baseOnlyRow(), channelId: 'UC1', tags: [] };
			evictAfterContentCreated(client, row);

			expect((client.getQueryData(withTags) as any).content.items).toEqual([row, existingRow]);
		});

		it('a new video goes into the default general view (no saved layout), prepended', () => {
			const defaultView = libraryListRequest(parseGridParams(new URLSearchParams('')), null, null).queryKey;
			seed(client, defaultView, { content: { items: [existingRow], totalCount: 1, pageInfo: {} } });

			runOnSuccess((o) => useAddVideo(o), {
				createContentFromYouTube: { content: newRow, alreadyExisted: false },
			});

			expect((client.getQueryData(defaultView) as any).content.items).toEqual([newRow, existingRow]);
			expect((client.getQueryData(defaultView) as any).content.totalCount).toBe(2);
		});

		/** The Content fields CREATE_CONTENT_FROM_YOUTUBE selects on the new row. */
		function videoMutationFields(): Set<string> {
			const op = parse(CREATE_CONTENT_FROM_YOUTUBE).definitions.find(
				(d): d is OperationDefinitionNode => d.kind === Kind.OPERATION_DEFINITION,
			)!;
			const root = op.selectionSet.selections[0] as FieldNode;
			const content = root.selectionSet!.selections.find(
				(s): s is FieldNode => s.kind === Kind.FIELD && s.name.value === 'content',
			)!;
			return new Set(content.selectionSet!.selections.flatMap((s) => (s.kind === Kind.FIELD ? [s.name.value] : [])));
		}

		it('the video mutation selects every base field, so a new video can go into a base-only list', () => {
			const selected = videoMutationFields();
			expect(LIBRARY_BASE.fields.filter((f) => !selected.has(f))).toEqual([]);
		});

		it('the video mutation selects every field of the default general view, so a new video goes into it', () => {
			const selected = videoMutationFields();
			const { fields } = libraryListRequest(parseGridParams(new URLSearchParams('')), null, null);
			expect(fields.filter((f) => !selected.has(f))).toEqual([]);
		});

		it('prepends to a list whose fields the new row has, and refetches one needing a field it lacks', () => {
			const covered = queryKeys.content.list({ first: 50, fields: 'LibCol_tags' });
			const needsCustomFields = queryKeys.content.list({ first: 50, fields: 'LibCol_effectiveDate' });
			seed(client, covered, { content: { items: [existingRow], totalCount: 1, pageInfo: {} } });
			seed(client, needsCustomFields, { content: { items: [existingRow], totalCount: 1, pageInfo: {} } });

			runOnSuccess((o) => useAddVideo(o), {
				createContentFromYouTube: { content: newRow, alreadyExisted: false },
			});

			expect((client.getQueryData(covered) as any).content.items).toEqual([newRow, existingRow]);
			// No partial row: the list keeps what it had and is marked stale.
			expect((client.getQueryData(needsCustomFields) as any).content.items).toEqual([existingRow]);
			expect((client.getQueryData(needsCustomFields) as any).content.totalCount).toBe(1);
			expect(invalidationOutcome(client, [covered, needsCustomFields, detail])).toEqual({
				invalidated: [covered, needsCustomFields],
				untouched: [detail],
			});
		});

		it('an on-screen list that cannot take the row refetches; one that took it does not', async () => {
			const covered = queryKeys.content.list({ first: 50, fields: 'LibCol_tags' });
			const needsCustomFields = queryKeys.content.list({ first: 50, fields: 'LibCol_effectiveDate' });
			const page = { content: { items: [existingRow], totalCount: 1, pageInfo: {} } };
			seed(client, covered, page);
			seed(client, needsCustomFields, page);
			const coveredFetch = countingFetch(page);
			const needsFetch = countingFetch(page);
			const stops = [
				new QueryObserver(client, { queryKey: covered, queryFn: coveredFetch, staleTime: 60_000 }).subscribe(() => {}),
				new QueryObserver(client, { queryKey: needsCustomFields, queryFn: needsFetch, staleTime: 60_000 }).subscribe(
					() => {},
				),
			];

			runOnSuccess((o) => useAddVideo(o), {
				createContentFromYouTube: { content: newRow, alreadyExisted: false },
			});
			await vi.waitFor(() => expect(needsFetch.fetches()).toBe(1));
			expect(coveredFetch.fetches()).toBe(0);
			stops.forEach((stop) => stop());
		});

		it('a list naming a fragment no column has is refetched, never patched', () => {
			const unknown = queryKeys.content.list({ first: 50, fields: 'LibCol_gone' });
			seed(client, unknown, { content: { items: [existingRow], totalCount: 1, pageInfo: {} } });
			runOnSuccess((o) => useAddVideo(o), {
				createContentFromYouTube: { content: newRow, alreadyExisted: false },
			});
			expect((client.getQueryData(unknown) as any).content.items).toEqual([existingRow]);
			expect(invalidationOutcome(client, [unknown]).invalidated).toEqual([unknown]);
		});
	});

	describe('useAddVideo', () => {
		// Pinned regression: the claims list is a bare array, and the old updater read `.content.items` on it.
		it('does not throw when the claims list is cached as a bare array', () => {
			expect(() =>
				runOnSuccess((o) => useAddVideo(o), {
					createContentFromYouTube: { content: newRow, alreadyExisted: false },
				}),
			).not.toThrow();
			expect(client.getQueryData(claims)).toEqual([{ id: 'c1' }]);
		});

		it('prepends a new video to the library list and marks every list stale', () => {
			runOnSuccess((o) => useAddVideo(o), {
				createContentFromYouTube: { content: newRow, alreadyExisted: false },
			});

			expect(libraryItems()).toEqual([newRow, existingRow]);
			expect((client.getQueryData(libraryList) as any).content.totalCount).toBe(2);
			// Discover's narrower rows are marked stale, never patched with a full row.
			expect(client.getQueryData(discoverLibrary)).toEqual({ content: { items: [existingRow] } });
			expect(invalidationOutcome(client, allKeys)).toEqual({
				invalidated: [libraryList, claims, itemPicker, comparePicker, discoverLibrary],
				untouched: [detail],
			});
		});

		it('does not patch an existing video, but still marks the lists stale', () => {
			runOnSuccess((o) => useAddVideo(o), {
				createContentFromYouTube: { content: existingRow, alreadyExisted: true },
			});

			expect(libraryItems()).toEqual([existingRow]);
			expect(invalidationOutcome(client, [libraryList]).invalidated).toEqual([libraryList]);
		});

		it('still evicts with quiet: true', () => {
			runOnSuccess(
				(o) => useAddVideo(o),
				{ createContentFromYouTube: { content: newRow, alreadyExisted: false } },
				true,
			);
			expect(libraryItems()).toEqual([newRow, existingRow]);
		});
	});

	describe.each([
		['useAddBook', (o?: { quiet: boolean }) => useAddBook(o), { createContentFromBook: { id: '900', name: 'A book' } }],
		[
			'useAddMovie',
			(o?: { quiet: boolean }) => useAddMovie(o),
			{ createContentFromMovie: { id: '900', name: 'A movie' } },
		],
		[
			'useAddPassage',
			(o?: { quiet: boolean }) => useAddPassage(o),
			{ createContentFromPassage: { id: '900', displayTitle: 'John 3:16' } },
		],
		[
			'useCreateWebPage',
			(o?: { quiet: boolean }) => useCreateWebPage(o),
			{ createContentFromWebPage: { content: { id: '900', name: 'A page' }, alreadyExisted: false } },
		],
		[
			'useCreateWebsite',
			(o?: { quiet: boolean }) => useCreateWebsite(o),
			{ createContent: { content: { id: '900', name: 'A site' }, alreadyExisted: false } },
		],
	])('%s', (_name, make, data) => {
		it('marks the library list stale without patching it, and does not throw with the claims list cached', () => {
			expect(() => runOnSuccess(make, data)).not.toThrow();

			// Find-or-create: the server can't say whether the row is new, so no prepend.
			expect(libraryItems()).toEqual([existingRow]);
			expect(invalidationOutcome(client, allKeys)).toEqual({
				invalidated: [libraryList, claims, itemPicker, comparePicker, discoverLibrary],
				untouched: [detail],
			});
		});

		it('still evicts with quiet: true', () => {
			runOnSuccess(make, data, true);
			expect(libraryItems()).toEqual([existingRow]);
			expect(invalidationOutcome(client, allKeys).invalidated).toContain(libraryList);
		});
	});
});
