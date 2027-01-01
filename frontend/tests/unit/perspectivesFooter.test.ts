import { describe, expect, it } from 'vitest';
import { buildContentMetricsArgs } from '#lib/components/perspectives/metricCellRenderers.js';
import { buildPerspectivesArgs, sortList, sortPatch, withMode } from '#lib/components/perspectives/tableState.js';
import { createPaging } from '#lib/components/perspectives/paging.svelte.js';
import { headerMinWidth } from '#lib/utils/grid-header-width.js';
import { exportPerspectives } from '#lib/components/perspectives/tableExport.js';
import { showGridFilters } from '#lib/components/perspectives/gridFilters.js';
import {
	DEFAULT_PERSPECTIVES_URL_STATE as BASE,
	parsePerspectivesUrl,
	serializePerspectivesUrl,
} from '#lib/utils/perspectivesMetrics/urlState.js';

const first = { after: null, before: null };

describe('footer state in the URL', () => {
	it('defaults to All, 25 rows', () => {
		expect([BASE.mode, BASE.size, BASE.then, BASE.hide]).toEqual(['all', 25, [], []]);
		expect(serializePerspectivesUrl(BASE)).toBe('/perspectives');
	});

	it('round-trips mode, size, extra sorts, cleared sort and hidden columns', () => {
		const state = parsePerspectivesUrl('?mode=loaded&size=50&sort=none&then=AGREEMENT.asc,item.desc&hide=owner');
		expect([state.mode, state.size, state.sort, state.hide]).toEqual(['loaded', 50, '', ['owner']]);
		expect(state.then).toEqual([
			{ col: 'AGREEMENT', dir: 'asc' },
			{ col: 'item', dir: 'desc' },
		]);
		expect(parsePerspectivesUrl(serializePerspectivesUrl(state))).toEqual(state);
	});
});

describe('server arguments by mode', () => {
	const ranges = [
		{ metric: 'QUALITY' as const, min: 7 },
		{ metric: 'ORIGINALITY' as const, min: 2 },
	];

	it('All sends the sort, every range and the page size', () => {
		const args = buildContentMetricsArgs({ ...BASE, ranges }, first, 10);
		expect(args.first).toBe(10);
		expect(args.columnRanges).toHaveLength(2);
		expect(args.sort).toMatchObject({ order: 'DESC', column: { metric: { metric: 'QUALITY' } } });
	});

	it('Loaded fetches 50 in a fixed order and leaves shown columns to the grid', () => {
		const args = buildContentMetricsArgs({ ...BASE, mode: 'loaded', ranges }, first, 10);
		expect(args.first).toBe(50);
		expect(args.sort).toEqual({ contentField: 'UPDATED_AT', order: 'DESC' });
		expect(args.columnRanges?.map((r) => r.column.metric.metric)).toEqual(['ORIGINALITY']);
	});

	it('treats a cleared sort as the server default', () => {
		expect(buildContentMetricsArgs({ ...BASE, sort: '' }, first, 25).sort).toEqual({
			contentField: 'UPDATED_AT',
			order: 'DESC',
		});
		const args = buildPerspectivesArgs({ ...BASE, pSort: '' }, 'PUBLIC', first);
		expect([args.sortBy, args.metricSort]).toEqual(['UPDATED_AT', undefined]);
	});

	it('does the same for single perspectives', () => {
		const args = buildPerspectivesArgs({ ...BASE, mode: 'loaded', ranges, pSort: 'QUALITY' }, 'PUBLIC', first);
		expect([args.first, args.sortBy, args.metricSort]).toEqual([50, 'UPDATED_AT', undefined]);
		expect(args.filter?.metricRanges?.map((r) => r.metric.metric)).toEqual(['ORIGINALITY']);
	});
});

describe('sort list', () => {
	it('holds one sort in All and several in Loaded', () => {
		const list = [
			{ col: 'item', dir: 'asc' as const },
			{ col: 'QUALITY', dir: 'desc' as const },
		];
		const all = sortPatch({ ...BASE, tab: 'content' }, list);
		expect(all).toEqual({ sort: 'NAME', dir: 'ASC', then: [] });
		const loaded = { ...BASE, mode: 'loaded' as const };
		expect(sortList({ ...loaded, ...sortPatch(loaded, list) })).toEqual(list);
		expect(sortList({ ...BASE, sort: '' })).toEqual([]);
	});
});

describe('client sorting', () => {
	const cols = [{ colId: 'QUALITY', sortable: true, comparator: () => 0 }, { colId: 'owner' }];

	it('keeps the server order in All', () => {
		expect(withMode(cols, false)).toEqual(cols);
	});

	it('makes room for the arrow and funnel a Loaded column gains', () => {
		const [col] = withMode([{ colId: 'UPDATED_AT', headerName: 'Updated', minWidth: 10 }], true);
		expect(col.minWidth).toBe(headerMinWidth('Updated'));
	});

	it('sorts in Loaded with blanks last either way, and filters text columns', () => {
		const [quality, owner] = withMode(cols, true);
		const compare = quality.comparator as unknown as (
			a: unknown,
			b: unknown,
			x: null,
			y: null,
			desc: boolean,
		) => number;
		expect(compare(1, 2, null, null, false)).toBeLessThan(0);
		expect(compare(null, 2, null, null, false)).toBeGreaterThan(0);
		expect(compare(null, 2, null, null, true)).toBeLessThan(0);
		expect([owner.sortable, owner.filter]).toEqual([true, 'agTextColumnFilter']);
	});
});

describe('grid-only filters', () => {
	const api = (model: Record<string, unknown>) => {
		let current = model;
		return {
			getFilterModel: () => current,
			setFilterModel: (next: Record<string, unknown> | null) => (current = next ?? {}),
		};
	};

	it('survive a URL filter change in Loaded and go in All', () => {
		const owner = { filterType: 'text', type: 'contains', filter: 'a' };
		const loaded = api({ owner });
		showGridFilters(loaded as never, ['MOVIE'], [], true);
		expect(Object.keys(loaded.getFilterModel())).toEqual(['owner', 'type']);
		const all = api({ owner });
		showGridFilters(all as never, [], []);
		expect(all.getFilterModel()).toEqual({});
	});
});

describe('paging', () => {
	it('walks three pages without repeating, ignoring a stale page', () => {
		const paging = createPaging();
		const page = (endCursor: string) => ({ hasNextPage: true, endCursor });
		paging.record(page('a'), false);
		paging.next();
		paging.record(page('a'), true);
		expect([paging.pageNum, paging.after]).toEqual([2, 'a']);
		paging.record(page('b'), false);
		paging.next();
		expect([paging.pageNum, paging.after]).toEqual([3, 'b']);
		paging.prev();
		expect(paging.after).toBe('a');
		paging.reset();
		expect([paging.pageNum, paging.after]).toEqual([1, null]);
	});
});

describe('export', () => {
	it('names the measure in the header and leaves out the add button', () => {
		const cols: [string, string][] = [
			['perspectize', ''],
			['item', 'Item'],
			['QUALITY', 'Quality'],
		];
		const api = {
			getAllDisplayedColumns: () =>
				cols.map(([id, headerName]) => ({ getColId: () => id, getColDef: () => ({ headerName }) })),
			forEachNodeAfterFilterAndSort: (cb: (n: unknown) => void) => cb({ data: { content: { url: 'u' } } }),
			getCellValue: ({ colKey }: { colKey: string }) => (colKey === 'QUALITY' ? '7.5' : 'A book'),
		};
		const table = exportPerspectives(api as never, 'print', { QUALITY: 'AVG' });
		expect(table.headers).toEqual(['Item', 'Quality (avg)']);
		expect(table.rows).toEqual([['A book', '7.5']]);
		expect(table.rowUrls).toEqual(['u']);
	});
});
