/**
 * The Library list is built from the chosen columns: the saved layout (or the view's default
 * columns), plus every sorted and URL-filtered column. These tests cover which columns count, the
 * key that carries the field set, and reusing a cached list with a larger field set.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashKey, type QueryClient } from '@tanstack/svelte-query';
import {
	LIBRARY_LIST_SHAPE,
	libraryChosenColIds,
	libraryListQuery,
	savedLayoutFor,
} from '#lib/queries/content/libraryListQuery.js';
import { libraryListRequest, type ContentResponse } from '#lib/queries/content/index.js';
import { libraryListQueryOptions } from '#lib/queries/content/useLibraryList.svelte.js';
import { largerCachedEntry } from '#lib/queries/fieldSelection/reuseLargerFieldSet.js';
import { buildTableQuery } from '#lib/queries/fieldSelection/index.js';
import { COLUMN_LAYOUTS_KEY, saveLayout } from '#lib/utils/columnLayouts.js';
import { LIBRARY_COLUMNS, defaultColumnVisibility, libraryColumn } from '#lib/utils/libraryColumns/index.js';
import { parseGridParams } from '#lib/utils/gridUrlState.js';
import { countingFetch, makeClient, mountConsumers } from '../../helpers/queryBudget';

vi.mock('#lib/queries/client.js', () => ({ graphqlRequest: vi.fn(), graphqlRequestAnonymous: vi.fn() }));

const params = (qs: string) => parseGridParams(new URLSearchParams(qs));

/** A saved layout with an entry for every column: `on` shown, the rest hidden. */
const only = (...on: string[]) => Object.fromEntries(LIBRARY_COLUMNS.map((c) => [c.colId, on.includes(c.colId)]));

const rows = (id: string): ContentResponse =>
	({
		content: {
			items: [{ id, name: id, addedByUserID: '1' }],
			pageInfo: { hasNextPage: false, endCursor: null, hasPreviousPage: false, startCursor: null },
			totalCount: 1,
		},
	}) as unknown as ContentResponse;

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('libraryChosenColIds', () => {
	it('with no saved layout, YouTube gets the general lg set (plus the default updatedAt sort and type filter)', () => {
		const chosen = libraryChosenColIds(params(''), null);
		const expected = defaultColumnVisibility('lg', 'general', 'youtube_video').visible;
		expect(new Set(chosen)).toEqual(new Set([...expected, 'updatedAt', 'type']));
	});

	it('a saved layout gives its true entries plus the pinned perspectize and item', () => {
		const chosen = libraryChosenColIds(params('sort=none&f=none'), only('views', 'channel'));
		expect(new Set(chosen)).toEqual(new Set(['perspectize', 'item', 'views', 'channel']));
	});

	it('a sort on views adds views, and a URL filter on a hidden column adds that column', () => {
		const chosen = libraryChosenColIds(params('sort=views.desc&f.channel=abc'), only('tags'));
		expect(chosen).toContain('views');
		expect(chosen).toContain('channel');
		expect(chosen).toContain('tags');
	});

	it('a column the saved layout has no entry for keeps the view default (a column added later)', () => {
		const defaults = defaultColumnVisibility('lg', 'general', null).visible;
		const added = defaults.find((colId) => libraryColumn(colId)?.data && colId !== 'tags');
		expect(added, 'a default general column with its own fragment').toBeDefined();
		const fragment = libraryColumn(added!)!.data!.name;

		const withoutEntry = Object.fromEntries(Object.entries(only('tags')).filter(([colId]) => colId !== added));
		expect(libraryListQuery(params('sort=none&f=none'), withoutEntry).fieldSetKey.split(',')).toContain(fragment);
		expect(libraryListQuery(params('sort=none&f=none'), only('tags')).fieldSetKey.split(',')).not.toContain(fragment);
	});

	it('ignores retired and unknown layout entries', () => {
		const chosen = libraryChosenColIds(params('sort=none&f=none'), { ...only('tags'), percentLiked: true, nope: true });
		expect(new Set(chosen)).toEqual(new Set(['perspectize', 'item', 'tags']));
	});

	it('the built query selects the chosen columns’ fragments only', () => {
		const built = libraryListQuery(params('sort=none&f=none'), only('tags', 'views'));
		expect(built.fieldSetKey).toBe('LibCol_tags');
		expect(built.query).toMatch(/^query ListContent\b/);
		expect(built).toBe(buildTableQuery(LIBRARY_LIST_SHAPE, [libraryColumn('tags')!.data!]));
	});
});

describe('savedLayoutFor: fallback to the default columns', () => {
	it('returns the saved layout of the params’ view', () => {
		saveLayout('movie', { budget: true });
		expect(savedLayoutFor(params('f.type=movie'))).toEqual({ budget: true });
		expect(savedLayoutFor(params(''))).toBeNull();
	});

	it('returns null when localStorage throws, and the request key is the default one', () => {
		const defaultKey = hashKey(libraryListRequest(params(''), null, null).queryKey);
		vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
			throw new Error('denied');
		});
		const layout = savedLayoutFor(params(''));
		expect(layout).toBeNull();
		expect(hashKey(libraryListRequest(params(''), null, layout).queryKey)).toBe(defaultKey);
	});

	it('returns null when the stored layouts are invalid JSON', () => {
		localStorage.setItem(COLUMN_LAYOUTS_KEY, '{not json');
		const layout = savedLayoutFor(params(''));
		expect(layout).toBeNull();
		expect(hashKey(libraryListRequest(params(''), null, layout).queryKey)).toBe(
			hashKey(libraryListRequest(params(''), null, null).queryKey),
		);
	});
});

describe('libraryListRequest: the field set is in the key, not the variables', () => {
	it('carries fields: fieldSetKey in the key and sends the built query', () => {
		const layout = only('tags', 'channel');
		const req = libraryListRequest(params(''), null, layout);
		const built = libraryListQuery(params(''), layout);
		expect(req.queryKey.at(-1)).toMatchObject({ fields: built.fieldSetKey });
		expect(req.fieldSetKey).toBe(built.fieldSetKey);
		expect(req.query).toBe(built.query);
		expect(req.fields).toBe(built.fields);
		expect(req.viewerScoped).toBe(false);
		expect(req.variables).not.toHaveProperty('fields');
	});

	it('adding a column changes the key, and removing one changes it too', () => {
		const base = only('tags', 'channel');
		const key = (layout: Record<string, boolean>) => hashKey(libraryListRequest(params(''), null, layout).queryKey);
		expect(key(only('tags', 'channel', 'description'))).not.toBe(key(base));
		expect(key(only('tags'))).not.toBe(key(base));
	});
});

describe('reusing a cached list with a larger field set', () => {
	let client: QueryClient;
	const larger = only('tags', 'channel', 'description');
	const smaller = only('tags');

	beforeEach(() => {
		client = makeClient();
	});

	const options = (layout: Record<string, boolean>, fetch: () => Promise<unknown>, qs = '') => ({
		...libraryListQueryOptions(libraryListRequest(params(qs), null, layout), client),
		queryFn: fetch,
	});

	it('a smaller field set mounts onto the larger entry: no fetch, same rows', async () => {
		const seeded = rows('big');
		client.setQueryData(libraryListRequest(params(''), null, larger).queryKey, seeded);
		const fetch = countingFetch(rows('fetched'));

		const stop = await mountConsumers(client, options(smaller, fetch), 1);
		expect(fetch.fetches()).toBe(0);
		expect(client.getQueryData(libraryListRequest(params(''), null, smaller).queryKey)).toEqual(seeded);
		stop();
	});

	it('a larger field set does not reuse a smaller entry: one fetch', async () => {
		client.setQueryData(libraryListRequest(params(''), null, smaller).queryKey, rows('small'));
		const fetch = countingFetch(rows('fetched'));

		const stop = await mountConsumers(client, options(larger, fetch), 1);
		expect(fetch.fetches()).toBe(1);
		stop();
	});

	it('largerCachedEntry ignores entries whose sort, filter or cursor differ', () => {
		client.setQueryData(libraryListRequest(params('mode=all&sort=views.desc'), null, larger).queryKey, rows('s'));
		client.setQueryData(libraryListRequest(params('mode=all&f.type=movie'), null, larger).queryKey, rows('f'));
		client.setQueryData(libraryListRequest(params('mode=all'), 'c10', larger).queryKey, rows('a'));

		expect(largerCachedEntry(client, libraryListRequest(params('mode=all'), null, smaller).queryKey)).toBeUndefined();

		client.setQueryData(libraryListRequest(params('mode=all'), null, larger).queryKey, rows('match'));
		expect(
			largerCachedEntry<ContentResponse>(client, libraryListRequest(params('mode=all'), null, smaller).queryKey)?.data,
		).toEqual(rows('match'));
	});

	it('largerCachedEntry ignores an entry whose field set does not cover the request', () => {
		client.setQueryData(libraryListRequest(params(''), null, only('channel')).queryKey, rows('other'));
		expect(largerCachedEntry(client, libraryListRequest(params(''), null, smaller).queryKey)).toBeUndefined();
	});

	it('largerCachedEntry skips an invalidated entry, so a stale list is fetched again', async () => {
		const key = libraryListRequest(params(''), null, larger).queryKey;
		client.setQueryData(key, rows('big'));
		await client.invalidateQueries({ queryKey: key });
		expect(largerCachedEntry(client, libraryListRequest(params(''), null, smaller).queryKey)).toBeUndefined();
	});
});
