/**
 * Library list timing, wired into the real ContentLibrary in a REAL browser.
 *
 * The build constant is stubbed true per test, and pushMeasurement is mocked so the one event
 * per page load can be counted. Covers: the event in card and grid view, nothing more on a view
 * switch, a seeded list reporting a cache hit, the flag off, and a throwing telemetry call
 * leaving the Library rendered.
 *
 * Route loads do not run here (demo mode skips them), so the record is begun by hand, as the
 * route's first line does. The route's own rerun guard is unit-tested in library-list-prefetch.
 *
 * Run: pnpm run test:browser --browser.headless=true library-list-timing
 */
import { render } from 'vitest-browser-svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page as browserPage } from 'vitest/browser';

import ContentLibraryTimingHarness from './fixtures/ContentLibraryTimingHarness.svelte';
import LibraryDrawnReportHarness from './fixtures/LibraryDrawnReportHarness.svelte';
import { page as routerPage } from '$app/state';
import { pushMeasurement } from '#lib/telemetry.js';
import { queryClient } from '#lib/queries/client.js';
import { libraryListRequest } from '#lib/queries/content/index.js';
import { savedLayoutFor } from '#lib/queries/content/libraryListQuery.js';
import { parseGridParams } from '#lib/utils/gridUrlState.js';
import { beginLibraryLoad } from '#lib/rum/libraryListTiming.js';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_MODE', 'true'));

vi.mock('#lib/telemetry.js', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/telemetry.js')>()),
	pushMeasurement: vi.fn(),
}));

const movie = (id: number) => ({
	id: String(id),
	name: `Film ${id}`,
	addedByUserID: '1',
	url: `https://www.themoviedb.org/movie/${id}`,
	contentType: 'MOVIE',
	length: 5400 + id * 600,
	lengthUnits: 'seconds',
	viewCount: null,
	likeCount: null,
	channelTitle: null,
	publishedAt: '2020-01-01T00:00:00Z',
	tags: [],
	description: null,
	movie: { tmdbId: id, revenue: 10_000_000 * id, budget: 1_000_000, genres: ['Drama'] },
	primaryCategory: null,
	createdAt: '2024-01-01T00:00:00Z',
	updatedAt: '2024-01-01T00:00:00Z',
});

const ITEMS = [movie(1), movie(2), movie(3)];
const LIST_PATH = 'http://localhost/activity?mode=loaded&f.type=MOVIE';
const LIST_DATA = {
	content: {
		items: ITEMS,
		pageInfo: { hasNextPage: false, hasPreviousPage: false, startCursor: null, endCursor: null },
		totalCount: ITEMS.length,
	},
	users: [],
};

function stubGraphql() {
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => {
			return new Response(JSON.stringify({ data: LIST_DATA }), {
				status: 200,
				headers: { 'content-type': 'application/json' },
			});
		}),
	);
}

// The mock's `url` is a plain value; the real `page` type is read-only, hence the cast.
const setUrl = (url: URL) => ((routerPage as unknown as { url: URL }).url = url);

const thumbs = () =>
	document.querySelectorAll('[data-testid="activity-card-list"] [data-testid^="card-thumb-"]').length;
const gridCells = () => document.querySelectorAll('.ag-center-cols-container .ag-cell').length;
const sent = () => vi.mocked(pushMeasurement).mock.calls;
const domAtSend: { thumbs: number; cells: number }[] = [];

beforeEach(() => {
	localStorage.clear();
	queryClient.clear();
	vi.mocked(pushMeasurement).mockReset();
	domAtSend.length = 0;
	vi.mocked(pushMeasurement).mockImplementation(async () => {
		// What is on the page at the moment the report is sent.
		domAtSend.push({ thumbs: thumbs(), cells: gridCells() });
	});
	stubGraphql();
	vi.stubGlobal('__RUM_TIMING_LIBRARY_LIST__', true);
	setUrl(new URL(LIST_PATH));
	beginLibraryLoad(performance.now());
});

afterEach(async () => {
	// The ContentLibrary filter-to-URL debounce (500ms) can fire after the grid is gone; wait it out.
	await new Promise((r) => setTimeout(r, 600));
	await browserPage.viewport(1280, 800);
	queryClient.clear();
	localStorage.clear();
	vi.unstubAllGlobals();
});

describe('Library list timing (flag on)', () => {
	it('(a) card view: one measurement, sent while the cards are in the page', async () => {
		await browserPage.viewport(600, 800);
		render(ContentLibraryTimingHarness);

		await expect.poll(thumbs).toBe(ITEMS.length);
		await expect.poll(() => sent().length).toBe(1);

		// Checked first: the report must have gone out once every card was in the page.
		expect(domAtSend[0].thumbs).toBe(ITEMS.length);
		const [type, values, context] = sent()[0];
		expect(type).toBe('library_list_timing');
		expect(context).toEqual({ source: 'component', cache: 'miss', view: 'cards' });
		expect(values.rows).toBe(ITEMS.length);
		expect(values.total_ms).toBeGreaterThanOrEqual(0);
	});

	it('(b) grid view: one measurement, sent while the grid cells are in the page', async () => {
		await browserPage.viewport(1280, 800);
		render(ContentLibraryTimingHarness);

		await expect.poll(gridCells).toBeGreaterThan(0);
		await expect.poll(() => sent().length).toBe(1);

		// Checked first: grid cells (not just rows) were in the page when the report went out.
		expect(domAtSend[0].cells).toBeGreaterThan(0);
		const [type, values, context] = sent()[0];
		expect(type).toBe('library_list_timing');
		expect(context).toEqual({ source: 'component', cache: 'miss', view: 'grid' });
		expect(values.rows).toBe(ITEMS.length);
	});

	it('waits for the current grid query even after placeholder rows render', async () => {
		const { rerender } = await render(LibraryDrawnReportHarness, { loading: true, rows: 1 });
		await rerender({ loading: true, rows: 2 });
		expect(sent()).toHaveLength(0);

		await rerender({ loading: false, rows: 3 });
		await expect.poll(() => sent().length).toBe(1);
		expect(sent()[0][1].rows).toBe(3);
	});

	it('(c) switching between card and grid view sends nothing more', async () => {
		await browserPage.viewport(1280, 800);
		render(ContentLibraryTimingHarness);
		await expect.poll(gridCells).toBeGreaterThan(0);
		await expect.poll(() => sent().length).toBe(1);

		await browserPage.viewport(600, 800);
		await expect.poll(thumbs).toBe(ITEMS.length);
		await new Promise((r) => setTimeout(r, 150));
		expect(sent()).toHaveLength(1);

		await browserPage.viewport(1280, 800);
		await expect.poll(gridCells).toBeGreaterThan(0);
		await new Promise((r) => setTimeout(r, 150));
		expect(sent()).toHaveLength(1);
	});

	it('(d) a list already in the shared cache reports cache hit', async () => {
		// Seeded before the load begins, so no list request is timed for this key.
		const params = parseGridParams(new URLSearchParams(LIST_PATH.split('?')[1]));
		const request = libraryListRequest(params, null, savedLayoutFor(params));
		queryClient.setQueryData(request.queryKey, LIST_DATA);
		beginLibraryLoad(performance.now());

		await browserPage.viewport(1280, 800);
		render(ContentLibraryTimingHarness);

		await expect.poll(() => sent().length).toBe(1);
		expect(sent()[0][2]).toEqual({ source: 'component', cache: 'hit', view: 'grid' });
	});

	it('(f) a telemetry call that throws leaves the Library rendered', async () => {
		vi.mocked(pushMeasurement).mockImplementation(() => {
			throw new Error('telemetry down');
		});
		await browserPage.viewport(1280, 800);
		render(ContentLibraryTimingHarness);

		await expect.poll(gridCells).toBeGreaterThan(0);
		await expect.poll(() => sent().length).toBe(1);
		expect(gridCells()).toBeGreaterThan(0);
	});
});

describe('Library list timing (flag off, the default build)', () => {
	it('(e) sends nothing and the Library renders', async () => {
		vi.stubGlobal('__RUM_TIMING_LIBRARY_LIST__', false);
		await browserPage.viewport(1280, 800);
		render(ContentLibraryTimingHarness);

		await expect.poll(gridCells).toBeGreaterThan(0);
		await new Promise((r) => setTimeout(r, 150));
		expect(sent()).toHaveLength(0);
	});
});
