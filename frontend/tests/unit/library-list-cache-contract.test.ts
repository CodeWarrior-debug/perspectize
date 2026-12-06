/**
 * Cache contract for useLibraryList (frontend/CLAUDE.md, "Query caching & call budget"), against a
 * real QueryClient. Key parity with the route prefetch is in library-list-prefetch.test.ts and the
 * key-per-variable rule in library-list-request.test.ts; this file covers what the hook adds: no
 * fetch on a prefetched mount, one fetch for two mounts, the cursor stack, and the field set built
 * from the saved column layout (prefetch parity, the viewer-scoped skip, and paging kept when the
 * layout grows).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/svelte';
import type { QueryClient } from '@tanstack/svelte-query';
import { libraryListRequest, type ContentResponse } from '#lib/queries/content/index.js';
import { LIBRARY_LIST_SHAPE, savedLayoutFor } from '#lib/queries/content/libraryListQuery.js';
import { prefetchLibraryList } from '#lib/queries/content/prefetchLibraryList.js';
import { buildTableQuery, columnFragment } from '#lib/queries/fieldSelection/index.js';
import { graphqlRequest, graphqlRequestAnonymous } from '#lib/queries/client.js';
import { saveLayout } from '#lib/utils/columnLayouts.js';
import { LIBRARY_COLUMNS } from '#lib/utils/libraryColumns/index.js';
import { parseGridParams } from '#lib/utils/gridUrlState.js';
import type { useLibraryList } from '#lib/queries/content/useLibraryList.svelte.js';
import LibraryListProbe from '../helpers/LibraryListProbe.svelte';
import { makeClient } from '../helpers/queryBudget';

let client: QueryClient;

vi.mock('@tanstack/svelte-query', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@tanstack/svelte-query')>();
	return {
		...actual,
		// Every query the hook creates (the list and the usernames lookup) runs on the test's client.
		createQuery: (options: Parameters<typeof actual.createQuery>[0]) => actual.createQuery(options, () => client),
		useQueryClient: () => client,
	};
});
vi.mock('#lib/queries/client.js', () => ({ graphqlRequest: vi.fn(), graphqlRequestAnonymous: vi.fn() }));

function page(endCursor: string, items = 2): ContentResponse {
	return {
		content: {
			items: Array.from({ length: items }, (_, i) => ({
				id: `${endCursor}-${i}`,
				name: `Item ${i}`,
				addedByUserID: '1',
			})),
			pageInfo: { hasNextPage: true, endCursor, hasPreviousPage: false, startCursor: null },
			totalCount: 40,
		},
	} as unknown as ContentResponse;
}

const request = (qs: string, after: string | null = null) => {
	const params = parseGridParams(new URLSearchParams(qs));
	return libraryListRequest(params, after, savedLayoutFor(params));
};

/** A saved layout with an entry for every column: `on` shown, the rest hidden. */
const only = (...on: string[]) => Object.fromEntries(LIBRARY_COLUMNS.map((c) => [c.colId, on.includes(c.colId)]));

/** True for the built Library list document (the usernames lookup is a different one). */
const isListDoc = (doc: unknown) => typeof doc === 'string' && /^query ListContent\b/.test(doc);

/** The list calls made so far. */
function listCalls() {
	return vi.mocked(graphqlRequest).mock.calls.filter(([doc]) => isListDoc(doc));
}

/** When true, the server returns each page's rows in reverse (as an edit reorders updatedAt desc). */
let serverReversed = false;

beforeEach(() => {
	client = makeClient();
	serverReversed = false;
	localStorage.clear();
	vi.mocked(graphqlRequest).mockReset();
	vi.mocked(graphqlRequest).mockImplementation(async (doc: unknown, vars?: unknown) => {
		if (!isListDoc(doc)) return { users: [] };
		const after = (vars as { after: string | null }).after;
		const result = page(after === null ? 'c10' : `${after}-next`);
		if (serverReversed) result.content.items.reverse();
		return result;
	});
	vi.mocked(graphqlRequestAnonymous).mockReset();
	vi.mocked(graphqlRequestAnonymous).mockResolvedValue(page('c10'));
});

describe('useLibraryList cache contract', () => {
	it('a prefetched page costs no list fetch on mount', async () => {
		client.setQueryData(request('').queryKey, page('c10'));
		render(LibraryListProbe, { props: { qs: '' } });
		await waitFor(() => expect(screen.getByTestId('probe-rows').textContent).toBe('2'));
		expect(listCalls()).toHaveLength(0);
	});

	it('two Libraries on the same params cost one list fetch', async () => {
		render(LibraryListProbe, { props: { qs: 'mode=all' } });
		render(LibraryListProbe, { props: { qs: 'mode=all' } });
		await waitFor(() => expect(screen.getAllByTestId('probe-total').map((el) => el.textContent)).toEqual(['40', '40']));
		expect(listCalls()).toHaveLength(1);
	});

	it('Next after a cache hit sends the loaded page’s cursor (queryFn never ran for page 1)', async () => {
		client.setQueryData(request('mode=all').queryKey, page('c10'));
		const probe = render(LibraryListProbe, { props: { qs: 'mode=all' } });
		await waitFor(() => expect(screen.getByTestId('probe-rows').textContent).toBe('2'));
		expect(listCalls()).toHaveLength(0);

		await probe.rerender({ qs: 'mode=all&page=2' });
		await waitFor(() => expect(listCalls()).toHaveLength(1));
		expect(listCalls()[0][1]).toMatchObject({ after: 'c10' });
	});

	it('resetCursors() drops the stack: the list is back on the first page, served from cache', async () => {
		let list!: ReturnType<typeof useLibraryList>;
		const probe = render(LibraryListProbe, {
			props: { qs: 'mode=all', onList: (l: ReturnType<typeof useLibraryList>) => (list = l) },
		});
		await waitFor(() => expect(screen.getByTestId('probe-first').textContent).toBe('c10-0'));

		await probe.rerender({ qs: 'mode=all&page=2' });
		await waitFor(() => expect(screen.getByTestId('probe-first').textContent).toBe('c10-next-0'));
		expect(listCalls().map(([, vars]) => (vars as { after: string | null }).after)).toEqual([null, 'c10']);

		// The key carries the cursor, not the page number, so with no cursor the request is page 1's.
		list.resetCursors();
		await waitFor(() => expect(screen.getByTestId('probe-first').textContent).toBe('c10-0'));
		expect(listCalls()).toHaveLength(2);
	});

	it('"Loaded" mode never sends a cursor', async () => {
		render(LibraryListProbe, { props: { qs: 'mode=loaded&page=2' } });
		await waitFor(() => expect(listCalls()).toHaveLength(1));
		expect(listCalls()[0][1]).toMatchObject({ after: null });
	});
});

describe('useLibraryList: the field set follows the saved column layout', () => {
	it.each([
		['the default columns', null],
		['a saved layout', { tags: true, description: true }],
	])('the route prefetch fills the key the hook reads (%s): the mount costs no fetch', async (_name, layout) => {
		if (layout) saveLayout('general', layout);
		const params = parseGridParams(new URLSearchParams(''));
		await prefetchLibraryList(client, libraryListRequest(params, null, savedLayoutFor(params)));
		expect(graphqlRequestAnonymous).toHaveBeenCalledTimes(1);

		render(LibraryListProbe, { props: { qs: '' } });
		await waitFor(() => expect(screen.getByTestId('probe-rows').textContent).toBe('2'));
		expect(listCalls()).toHaveLength(0);
	});

	it('the prefetch makes no request when a viewer-scoped fragment is in the field set', async () => {
		const scopedFragment = columnFragment('fragment LibTest_viewerScoped on Content { perspectiveCount }', {
			viewerScoped: true,
		});
		const built = buildTableQuery({ ...LIBRARY_LIST_SHAPE, operationName: 'ListContentScopedTest' }, [scopedFragment]);
		const req = { ...request(''), query: built.query, fields: built.fields, viewerScoped: built.viewerScoped };

		await prefetchLibraryList(client, req);
		expect(graphqlRequestAnonymous).not.toHaveBeenCalled();
		expect(client.getQueryCache().getAll()).toHaveLength(0);
	});

	it('a grown layout fetches the new field set; a shrunk one reuses the loaded rows', async () => {
		saveLayout('general', only('tags'));
		const probe = render(LibraryListProbe, { props: { qs: '', layoutVersion: 0 } });
		await waitFor(() => expect(listCalls()).toHaveLength(1));

		saveLayout('general', only('tags', 'description'));
		await probe.rerender({ qs: '', layoutVersion: 1 });
		await waitFor(() => expect(listCalls()).toHaveLength(2));
		expect(listCalls()[1][0]).toMatch(/fragment LibCol_description /);

		saveLayout('general', only('description'));
		await probe.rerender({ qs: '', layoutVersion: 2 });
		await waitFor(() => expect(screen.getByTestId('probe-loading').textContent).toBe('idle'));
		expect(screen.getByTestId('probe-rows').textContent).toBe('2');
		expect(listCalls()).toHaveLength(2);
	});

	it('keeps the rows where the user saw them when a column is shown or hidden', async () => {
		saveLayout('general', only('tags'));
		let list!: ReturnType<typeof useLibraryList>;
		const probe = render(LibraryListProbe, {
			props: { qs: '', layoutVersion: 0, onList: (l: ReturnType<typeof useLibraryList>) => (list = l) },
		});
		await waitFor(() => expect(screen.getByTestId('probe-first').textContent).toBe('c10-0'));

		// The server now returns the other order; a refetch of the same list keeps the order shown.
		serverReversed = true;
		await list.refetch();
		await waitFor(() => expect(listCalls()).toHaveLength(2));
		expect(screen.getByTestId('probe-first').textContent).toBe('c10-0');

		// Grow: a new field set is fetched (server order reversed), and the order shown is kept.
		saveLayout('general', only('tags', 'description'));
		await probe.rerender({ qs: '', layoutVersion: 1, onList: () => {} });
		await waitFor(() => expect(listCalls()).toHaveLength(3));
		await waitFor(() => expect(screen.getByTestId('probe-loading').textContent).toBe('idle'));
		expect(screen.getByTestId('probe-first').textContent).toBe('c10-0');

		// Shrink: the larger entry is reused, still in the order shown.
		saveLayout('general', only('description'));
		await probe.rerender({ qs: '', layoutVersion: 2, onList: () => {} });
		await waitFor(() => expect(screen.getByTestId('probe-loading').textContent).toBe('idle'));
		expect(listCalls()).toHaveLength(3);
		expect(screen.getByTestId('probe-first').textContent).toBe('c10-0');
	});

	it('"All" mode on page 3 keeps its page when the layout grows: same cursor, stack intact', async () => {
		const probe = render(LibraryListProbe, { props: { qs: 'mode=all', layoutVersion: 0 } });
		await waitFor(() => expect(screen.getByTestId('probe-first').textContent).toBe('c10-0'));
		await probe.rerender({ qs: 'mode=all&page=2', layoutVersion: 0 });
		await waitFor(() => expect(screen.getByTestId('probe-first').textContent).toBe('c10-next-0'));
		await probe.rerender({ qs: 'mode=all&page=3', layoutVersion: 0 });
		await waitFor(() => expect(screen.getByTestId('probe-first').textContent).toBe('c10-next-next-0'));
		const afters = () => listCalls().map(([, vars]) => (vars as { after: string | null }).after);
		expect(afters()).toEqual([null, 'c10', 'c10-next']);

		saveLayout('general', only('tags', 'description'));
		await probe.rerender({ qs: 'mode=all&page=3', layoutVersion: 1 });
		await waitFor(() => expect(listCalls()).toHaveLength(4));
		expect(afters()[3]).toBe('c10-next');

		// The stack was not reset: the next page still has its cursor.
		await probe.rerender({ qs: 'mode=all&page=4', layoutVersion: 1 });
		await waitFor(() => expect(listCalls()).toHaveLength(5));
		expect(afters()[4]).toBe('c10-next-next');
	});
});
