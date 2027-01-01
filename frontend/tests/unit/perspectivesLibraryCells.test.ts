import { describe, expect, it, vi } from 'vitest';
import { buildRollupFixedColumns } from '#lib/components/perspectives/rollupColumns.js';
import { createPerspectiveContentRenderer } from '#lib/components/perspectives/perspectiveRowRenderers.js';
import { LIST_CONTENT_METRICS, LIST_PERSPECTIVES_PAGE } from '#lib/queries/metrics/index.js';
import { drillDownPatch } from '#lib/utils/perspectivesMetrics/urlState.js';

function row(overrides: Record<string, unknown> = {}) {
	return {
		contributors: 5,
		minePerspectiveID: null,
		minePrivacy: null,
		cells: [],
		content: { id: '101', name: 'A book', displayTitle: null, url: null, contentType: 'BOOK', book: null },
		...overrides,
	} as never;
}

function render(colId: string, data: never, handlers = { onOpenDetails: vi.fn(), onDrillDown: vi.fn() }) {
	const col = buildRollupFixedColumns(handlers).find((c) => c.colId === colId)!;
	const el = (col.cellRenderer as (p: { data: never }) => HTMLElement)({ data });
	return { el, handlers };
}

describe('rollup fixed columns', () => {
	it('uses the Library add icon without a perspective and the edit icon with one', () => {
		expect(render('perspectize', row()).el.title).toBe('Add a perspective');
		expect(render('perspectize', row({ minePerspectiveID: '9' })).el.title).toBe('Edit your perspective');
	});

	it('renders the Library item cell and opens details on click', () => {
		const { el, handlers } = render('item', row());
		expect(el.querySelector('[data-testid="item-thumb"]')).not.toBeNull();
		el.click();
		expect(handlers.onOpenDetails).toHaveBeenCalledWith('101');
	});

	it('shows the perspective count as a drill-down', () => {
		const data = row();
		const { el, handlers } = render('contributors', data);
		expect(el.textContent).toBe('5 ›');
		el.querySelector('button')!.click();
		expect(handlers.onDrillDown).toHaveBeenCalledWith(data);
	});

	it('says Yours when only the viewer has one, and shows a dash when nobody has', () => {
		expect(render('contributors', row({ contributors: 0, minePerspectiveID: '9' })).el.textContent).toBe('Yours ›');
		const empty = render('contributors', row({ contributors: 0 })).el;
		expect(empty.textContent).toBe('—');
		expect(empty.querySelector('button')).toBeNull();
	});
});

describe('drillDownPatch', () => {
	it('opens Public and clears the item search', () => {
		expect(drillDownPatch(row({ minePerspectiveID: '9', minePrivacy: 'PRIVATE' }), 'EVERYONE')).toEqual({
			tab: 'perspectives',
			contentId: '101',
			contentName: 'A book',
			pScope: 'PUBLIC',
			q: '',
		});
	});

	it('opens Mine when the only perspective is the viewer’s private one', () => {
		const only = { minePerspectiveID: '9', minePrivacy: 'PRIVATE' };
		expect(drillDownPatch(row({ ...only, contributors: 0 }), 'EVERYONE').pScope).toBe('MINE');
		expect(drillDownPatch(row({ ...only, contributors: 1 }), 'MINE').pScope).toBe('MINE');
		expect(drillDownPatch(row({ minePrivacy: 'PUBLIC', contributors: 1 }), 'MINE').pScope).toBe('PUBLIC');
	});
});

describe('breakout content cell', () => {
	it('renders the Library item cell for the perspective’s content', () => {
		const open = vi.fn();
		const el = createPerspectiveContentRenderer(open)({
			data: { content: { id: '101', name: 'A book', url: null, contentType: 'BOOK' } } as never,
		}) as HTMLElement;
		el.click();
		expect(open).toHaveBeenCalledWith('101');
		expect(el.querySelector('[data-testid="item-thumb"]')).not.toBeNull();
	});
});

describe('metric queries', () => {
	it('select the passage verses the item icon needs', () => {
		for (const query of [LIST_CONTENT_METRICS, LIST_PERSPECTIVES_PAGE]) {
			expect(query).toContain('verseStartID');
			expect(query).toContain('verseEndID');
		}
	});
});
