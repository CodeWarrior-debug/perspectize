import { describe, expect, it, vi } from 'vitest';
import { buildContentMetricsColumnDefs } from '#lib/components/perspectives/metricCellRenderers.js';
import { buildBreakoutColumns } from '#lib/components/perspectives/breakoutColumns.js';
import {
	filterableMetrics,
	gridFilterModel,
	rangesFromFilterModel,
	sortsFromColumnState,
} from '#lib/components/perspectives/gridFilters.js';
import { metricHeaderTemplate } from '#lib/components/perspectives/metricHeader.js';
import { DEFAULT_PERSPECTIVES_URL_STATE } from '#lib/utils/perspectivesMetrics/urlState.js';

const handlers = { onOpenDetails: vi.fn(), onDrillDown: vi.fn() };
const rollup = (patch = {}) =>
	buildContentMetricsColumnDefs({ urlState: { ...DEFAULT_PERSPECTIVES_URL_STATE, ...patch }, ...handlers });

describe('metric header template', () => {
	const host = document.createElement('div');
	host.innerHTML = metricHeaderTemplate('QUALITY', 'MEDIAN');

	it('keeps the stock sort and filter parts', () => {
		for (const ref of ['eLabel', 'eText', 'eFilter', 'eFilterButton', 'eSortIndicator']) {
			expect(host.querySelector(`[data-ref="${ref}"]`)).not.toBeNull();
		}
	});

	it('centres the measure chip under the name, outside the sort target', () => {
		const chip = host.querySelector('[data-agg-chip="QUALITY"]')!;
		expect(chip.textContent).toBe('median ▾');
		expect(chip.closest('[data-ref="eLabel"]')).toBeNull();
		expect(chip.parentElement!.classList.contains('items-center')).toBe(true);
		expect(chip.parentElement!.querySelector('[data-ref="eText"]')).not.toBeNull();
		// The arrow and funnel hang outside the pair, so they don't push the chip off centre.
		for (const ref of ['eFilter', 'eFilterButton', 'eSortIndicator']) {
			expect(host.querySelector(`[data-ref="${ref}"]`)!.closest('.absolute.right-full')).not.toBeNull();
		}
	});

	it('is quiet for the average and accented for any other measure', () => {
		const chipClass = (agg: 'AVG' | 'MEDIAN') => {
			host.innerHTML = metricHeaderTemplate('QUALITY', agg);
			return host.querySelector('[data-agg-chip]')!.className;
		};
		expect(chipClass('AVG')).toContain('text-muted-foreground');
		expect(chipClass('AVG')).toContain('border-border/60');
		expect(chipClass('MEDIAN')).toContain('text-primary');
	});
});

describe('rollup metric columns', () => {
	it('sort and filter in display units, leaving the order to the server', () => {
		const col = rollup({ aggs: { AGREEMENT: 'COUNT' } }).find((c) => c.colId === 'QUALITY')!;
		expect(col.sortable).toBe(true);
		expect(col.filter).toBe('agNumberColumnFilter');
		expect((col.comparator as (a: number, b: number) => number)(1, 2)).toBe(0);
		const value = col.valueGetter as (p: unknown) => number | null;
		expect(value({ data: { cells: [{ value: 7500 }] } })).toBe(7.5);
		expect(value({ data: { cells: [null] } })).toBeNull();
		const count = rollup({ aggs: { AGREEMENT: 'COUNT' } }).find((c) => c.colId === 'AGREEMENT')!;
		expect((count.valueGetter as (p: unknown) => number)({ data: { cells: [null, { value: 3 }] } })).toBe(3);
	});
});

describe('breakout metric columns', () => {
	const build = (aggs = {}) =>
		buildBreakoutColumns({ optionals: [], aggs, onOpenDetails: vi.fn(), viewerUserId: () => null });

	it('filter single ratings, except where the measure is a count or spread', () => {
		expect(build().find((c) => c.colId === 'QUALITY')!.filter).toBe('agNumberColumnFilter');
		expect(build({ QUALITY: 'COUNT' }).find((c) => c.colId === 'QUALITY')!.filter).toBe(false);
	});
});

describe('grid filters and URL ranges', () => {
	const ranges = [
		{ metric: 'QUALITY' as const, min: 7 },
		{ metric: 'AGREEMENT' as const, max: 5 },
		{ metric: 'IMPORTANCE' as const, min: 2, max: 8 },
	];

	it('round-trips at-least, at-most and range', () => {
		const model = gridFilterModel(['MOVIE'], ranges)!;
		expect(model.QUALITY).toEqual({ filterType: 'number', type: 'greaterThanOrEqual', filter: 7 });
		expect(model.type).toEqual({ filterType: 'set', values: ['movie'] });
		expect(rangesFromFilterModel(model, ['QUALITY', 'AGREEMENT', 'IMPORTANCE'], [])).toEqual(ranges);
	});

	it('removes a cleared range but keeps ranges on columns not shown', () => {
		expect(rangesFromFilterModel({}, ['QUALITY'], ranges)).toEqual(ranges.slice(1));
	});

	it('is null with nothing to filter', () => {
		expect(gridFilterModel([], [])).toBeNull();
	});
});

describe('header sort order', () => {
	it('follows the sort index, not the column order', () => {
		expect(
			sortsFromColumnState([
				{ colId: 'item', sort: 'asc', sortIndex: 1 },
				{ colId: 'QUALITY', sort: 'desc', sortIndex: 0 },
				{ colId: 'owner', sort: null },
			]),
		).toEqual([
			{ col: 'QUALITY', dir: 'desc' },
			{ col: 'item', dir: 'asc' },
		]);
	});
});

describe('breakout keeps the server’s order and the URL’s ranges', () => {
	const cols = (aggs = {}) =>
		buildBreakoutColumns({ optionals: [], aggs, onOpenDetails: vi.fn(), viewerUserId: () => null });

	it('never re-sorts rows on the client', () => {
		for (const col of cols().filter((c) => c.sortable)) {
			expect((col.comparator as (a: unknown, b: unknown) => number)(2, 1)).toBe(0);
		}
	});

	it('keeps a count or spread range the grid has no filter for', () => {
		const shown = filterableMetrics(['QUALITY', 'AGREEMENT', 'IMPORTANCE'], { QUALITY: 'COUNT', AGREEMENT: 'STDDEV' });
		expect(shown).toEqual(['IMPORTANCE']);
		const ranges = [{ metric: 'QUALITY' as const, min: 3 }];
		expect(rangesFromFilterModel({}, shown, ranges)).toEqual(ranges);
	});
});

describe('rollup metric columns are centred', () => {
	const col = rollup().find((c) => c.colId === 'QUALITY')!;

	it('centres the value under the heading', () => {
		expect(col.type).toBeUndefined();
		const render = col.cellRenderer as (p: unknown) => HTMLElement;
		const cell = render({ data: { cells: [{ value: 7500, n: 1 }] } });
		expect(cell.classList.contains('items-center')).toBe(true);
		expect((cell.firstElementChild as HTMLElement).classList.contains('justify-center')).toBe(true);
	});

	it('centres the name, hanging the arrow and funnel outside it', () => {
		const host = document.createElement('div');
		host.innerHTML = metricHeaderTemplate('QUALITY', 'AVG');
		expect(host.firstElementChild!.classList.contains('justify-center')).toBe(true);
		const icons = host.querySelector('[data-ref="eSortIndicator"]')!.parentElement!;
		expect(icons.classList.contains('absolute')).toBe(true);
		expect(icons.classList.contains('right-full')).toBe(true);
	});
});

describe('perspective count column', () => {
	it('is centred, with the count in bold', () => {
		const col = rollup().find((c) => c.colId === 'contributors')!;
		expect(col.type).toBeUndefined();
		const render = col.cellRenderer as (p: unknown) => HTMLElement;
		const cell = render({ data: { contributors: 2 } });
		expect(cell.classList.contains('justify-center')).toBe(true);
		expect(cell.querySelector('button')!.classList.contains('font-bold')).toBe(true);
	});
});
