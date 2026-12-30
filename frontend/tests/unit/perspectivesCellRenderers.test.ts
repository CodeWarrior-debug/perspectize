import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ICellRendererParams } from '@ag-grid-community/core';
import {
	MetricHeaderComponent,
	buildContentFilterChips,
	buildContentMetricsArgs,
	createMetricCellRenderer,
	type MetricHeaderParams,
} from '#lib/components/perspectives/metricCellRenderers.js';
import {
	createOwnerCellRenderer,
	createReviewCellRenderer,
	getRowMetricValue,
	stripHtmlToText,
} from '#lib/components/perspectives/perspectiveRowRenderers.js';
import type { ContentMetricsRow, MetricCell, PerspectivesPageRow } from '#lib/queries/metrics/index.js';
import { DEFAULT_PERSPECTIVES_URL_STATE, type PerspectivesUrlState } from '#lib/utils/perspectivesMetrics/urlState.js';

function makeRect(): DOMRect {
	return {
		x: 100,
		y: 40,
		left: 100,
		top: 40,
		right: 180,
		bottom: 64,
		width: 80,
		height: 24,
		toJSON: () => ({}),
	} as DOMRect;
}

function makeContentRow(cells: MetricCell[], overrides: Partial<ContentMetricsRow> = {}): ContentMetricsRow {
	return {
		contributors: 5,
		minePerspectiveID: null,
		minePrivacy: null,
		cells,
		content: {
			id: '101',
			name: 'Thinking, Fast and Slow',
			url: null,
			contentType: 'BOOK',
			addedByUserID: '7',
			channelTitle: null,
			publishedAt: null,
			displayTitle: 'Thinking, Fast and Slow',
			privacy: 'PUBLIC',
			movie: null,
			book: null,
			webPage: null,
			customFields: null,
			createdAt: '2026-10-01T00:00:00Z',
			updatedAt: '2026-10-01T00:00:00Z',
			addedBy: { id: '7', username: 'ada' },
			primaryCategory: null,
		},
		...overrides,
	};
}

function makeMetricCell(overrides: Partial<MetricCell> = {}): MetricCell {
	return {
		value: 7500,
		n: 5,
		lowSample: false,
		mine: null,
		all: {
			count: 5,
			avg: 7500,
			median: 7600,
			min: 5000,
			max: 9500,
			stddev: 1400,
		},
		...overrides,
	};
}

function makeCellParams(data: ContentMetricsRow | undefined): ICellRendererParams<ContentMetricsRow> {
	return { data } as ICellRendererParams<ContentMetricsRow>;
}

function makePerspectiveRow(overrides: Partial<PerspectivesPageRow> = {}): PerspectivesPageRow {
	return {
		id: '501',
		userID: '7',
		contentID: '101',
		quality: 8500,
		agreement: 7000,
		importance: 9000,
		confidence: 6500,
		like: null,
		review: '<p>Sharp analysis &amp; clear framing.</p>',
		privacy: 'PUBLIC',
		description: null,
		customFields: null,
		feelings: null,
		createdAt: '2026-10-01T00:00:00Z',
		updatedAt: '2026-10-02T00:00:00Z',
		metricValues: [],
		user: { id: '7', username: 'ada' },
		content: {
			id: '101',
			name: 'Thinking, Fast and Slow',
			url: null,
			contentType: 'BOOK',
			channelTitle: null,
			displayTitle: 'Thinking, Fast and Slow',
			privacy: 'PUBLIC',
			movie: null,
			book: null,
			webPage: null,
			customFields: null,
		},
		...overrides,
	};
}

describe('MetricHeaderComponent', () => {
	afterEach(() => {
		document.body.replaceChildren();
		vi.restoreAllMocks();
	});

	function makeHeaderParams(overrides: Partial<MetricHeaderParams> = {}): MetricHeaderParams {
		return {
			metric: 'QUALITY',
			label: 'Quality',
			aggregator: 'AVG',
			sortDir: 'DESC',
			...overrides,
		} as unknown as MetricHeaderParams;
	}

	function createHeader(overrides: Partial<MetricHeaderParams> = {}) {
		const onToggleSort = vi.fn();
		const onOpenAggregatorMenu = vi.fn();
		const header = new MetricHeaderComponent();
		const params = makeHeaderParams({
			onToggleSort,
			onOpenAggregatorMenu,
			...overrides,
		});
		header.init(params);
		const gui = header.getGui();
		document.body.appendChild(gui);
		return { header, gui, onToggleSort, onOpenAggregatorMenu };
	}

	it('initializes DOM with uppercase label, active sort arrow, and aggregator chip', () => {
		const { gui } = createHeader({ sortDir: 'DESC', aggregator: 'MEDIAN' });
		const labelBtn = gui.querySelector<HTMLButtonElement>('button[aria-label="Sort by Quality"]');
		const chipBtn = gui.querySelector<HTMLButtonElement>('button[aria-label^="Change quality measure"]');

		expect(labelBtn).not.toBeNull();
		expect(labelBtn?.textContent).toContain('QUALITY');
		expect(labelBtn?.textContent).toContain('↓');
		expect(chipBtn?.textContent).toBe('median ▾');
	});

	it('triggers sort callback on label click and opens aggregator menu on chip click without sorting', () => {
		const { gui, onToggleSort, onOpenAggregatorMenu } = createHeader();
		const labelBtn = gui.querySelector<HTMLButtonElement>('button[aria-label="Sort by Quality"]')!;
		const chipBtn = gui.querySelector<HTMLButtonElement>('button[aria-label^="Change quality measure"]')!;
		vi.spyOn(chipBtn, 'getBoundingClientRect').mockReturnValue(makeRect());

		labelBtn.click();
		expect(onToggleSort).toHaveBeenCalledTimes(1);
		expect(onToggleSort).toHaveBeenCalledWith('QUALITY');
		expect(onOpenAggregatorMenu).not.toHaveBeenCalled();

		onToggleSort.mockClear();
		chipBtn.click();
		expect(onOpenAggregatorMenu).toHaveBeenCalledTimes(1);
		expect(onOpenAggregatorMenu.mock.calls[0][0]).toBe('QUALITY');
		expect(onToggleSort).not.toHaveBeenCalled();
	});

	it('refresh updates sort arrow and aggregator chip label', () => {
		const { header, gui, onToggleSort, onOpenAggregatorMenu } = createHeader({
			sortDir: 'DESC',
			aggregator: 'AVG',
		});

		const refreshed = header.refresh(
			makeHeaderParams({
				aggregator: 'STDDEV',
				sortDir: 'ASC',
				onToggleSort,
				onOpenAggregatorMenu,
			}),
		);
		expect(refreshed).toBe(true);

		const labelBtn = gui.querySelector<HTMLButtonElement>('button[aria-label="Sort by Quality"]')!;
		const chipBtn = gui.querySelector<HTMLButtonElement>('button[aria-label^="Change quality measure"]')!;
		expect(labelBtn.textContent).toContain('↑');
		expect(chipBtn.textContent).toBe('std dev ▾');

		header.refresh(
			makeHeaderParams({
				aggregator: 'COUNT',
				sortDir: null,
				onToggleSort,
				onOpenAggregatorMenu,
			}),
		);
		expect(labelBtn.textContent).not.toContain('↑');
		expect(labelBtn.textContent).not.toContain('↓');
		expect(chipBtn.textContent).toBe('count ▾');
	});
});

describe('createMetricCellRenderer', () => {
	it('renders normal AVG rating (7500 -> 7.5), sample n, and spread bar in EVERYONE scope', () => {
		const renderer = createMetricCellRenderer({
			columnIndex: 0,
			aggregator: 'AVG',
			scope: 'EVERYONE',
		});
		const row = makeContentRow([makeMetricCell({ value: 7500, n: 5 })]);
		const el = renderer(makeCellParams(row));

		expect(el.textContent).toContain('7.5');
		expect(el.textContent).toContain('n 5');
		expect(el.querySelector('[aria-hidden="true"]')).not.toBeNull();
		expect(el.querySelector('[aria-label="Contested ratings"]')).toBeNull();
	});

	it('renders em-dash empty marker for missing values and STDDEV with n < 2 (never 0 and never a privacy lock)', () => {
		const stddevRenderer = createMetricCellRenderer({
			columnIndex: 0,
			aggregator: 'STDDEV',
			scope: 'EVERYONE',
		});
		const singleRatingRow = makeContentRow([
			makeMetricCell({
				value: null,
				n: 1,
				lowSample: true,
				all: { count: 1, avg: 8000, median: 8000, min: 8000, max: 8000, stddev: null },
			}),
		]);
		const el = stddevRenderer(makeCellParams(singleRatingRow));

		expect(el.textContent).toContain('—');
		expect(el.textContent).not.toContain('0.00');
		expect(el.querySelector('svg')).toBeNull();

		const nullCellEl = stddevRenderer(makeCellParams(makeContentRow([])));
		expect(nullCellEl.textContent).toBe('—');
		expect(nullCellEl.querySelector('svg')).toBeNull();
	});

	it('shows the value for lowSample=true (n=2) with small-sample title hint and no privacy lock', () => {
		const renderer = createMetricCellRenderer({
			columnIndex: 0,
			aggregator: 'AVG',
			scope: 'EVERYONE',
		});
		const row = makeContentRow([
			makeMetricCell({
				value: 6200,
				n: 2,
				lowSample: true,
				all: { count: 2, avg: 6200, median: 6200, min: 5000, max: 7400, stddev: 1200 },
			}),
		]);
		const el = renderer(makeCellParams(row));

		expect(el.textContent).toContain('6.2');
		expect(el.textContent).toContain('n 2');
		const nBadge = Array.from(el.querySelectorAll('span')).find((s) => s.textContent === 'n 2');
		expect(nBadge?.title).toBe('Small sample (<3)');
		expect(el.querySelector('svg')).toBeNull();
	});

	it('shows contested indicator when stddev >= 2500 and n >= 2 in EVERYONE scope', () => {
		const renderer = createMetricCellRenderer({
			columnIndex: 0,
			aggregator: 'AVG',
			scope: 'EVERYONE',
		});
		const row = makeContentRow([
			makeMetricCell({
				value: 5000,
				n: 4,
				all: { count: 4, avg: 5000, median: 5000, min: 1000, max: 9000, stddev: 2500 },
			}),
		]);
		const el = renderer(makeCellParams(row));

		const flag = el.querySelector('[aria-label="Contested ratings"]');
		expect(flag).not.toBeNull();
		expect(flag?.getAttribute('title')).toContain('Contested');
	});

	it('renders raw integer value and omits redundant n label for COUNT aggregator', () => {
		const renderer = createMetricCellRenderer({
			columnIndex: 0,
			aggregator: 'COUNT',
			scope: 'EVERYONE',
		});
		const row = makeContentRow([
			makeMetricCell({
				value: 14,
				n: 14,
				all: { count: 14, avg: 7500, median: 7500, min: 4000, max: 9500, stddev: 1500 },
			}),
		]);
		const el = renderer(makeCellParams(row));

		expect(el.textContent).toContain('14');
		expect(el.textContent).not.toContain('n 14');
	});
});

describe('buildContentMetricsArgs & buildContentFilterChips', () => {
	it('scales AVG bounds by 1000, keeps COUNT bounds unscaled, sets minContributors from unrated, and sets gatherAll=true', () => {
		const baseState: PerspectivesUrlState = {
			...DEFAULT_PERSPECTIVES_URL_STATE,
			q: '  ethics  ',
			types: ['BOOK', 'MOVIE'],
			cols: ['QUALITY', 'CLARITY'],
			aggs: { CLARITY: 'COUNT' },
			ranges: [
				{ metric: 'QUALITY', min: 7.5, max: 9.2 },
				{ metric: 'CLARITY', min: 3, max: 12 },
			],
			unrated: false,
		};

		const ratedOnly = buildContentMetricsArgs(baseState, { after: 'c1', before: null }, 25);
		expect(ratedOnly.minContributors).toBe(1);
		expect(ratedOnly.gatherAll).toBe(true);
		expect(ratedOnly.filter).toEqual({ search: 'ethics', contentTypes: ['BOOK', 'MOVIE'] });
		expect(ratedOnly.columnRanges).toEqual([
			{
				column: { metric: { metric: 'QUALITY' }, aggregator: 'AVG' },
				min: 7500,
				max: 9200,
			},
			{
				column: { metric: { metric: 'CLARITY' }, aggregator: 'COUNT' },
				min: 3,
				max: 12,
			},
		]);
		expect(ratedOnly.first).toBe(25);
		expect(ratedOnly.after).toBe('c1');

		const withUnrated = buildContentMetricsArgs({ ...baseState, unrated: true }, { after: null, before: 'c0' }, 25);
		expect(withUnrated.minContributors).toBe(0);
		expect(withUnrated.last).toBe(25);
		expect(withUnrated.before).toBe('c0');
	});

	it('builds removable filter chips for search, types, ranges, and unrated', () => {
		const onUpdateState = vi.fn();
		const state: PerspectivesUrlState = {
			...DEFAULT_PERSPECTIVES_URL_STATE,
			q: 'bayesian',
			types: ['BOOK', 'MOVIE'],
			aggs: { CLARITY: 'COUNT' },
			ranges: [
				{ metric: 'QUALITY', min: 6, max: 9 },
				{ metric: 'CLARITY', min: 3 },
			],
			unrated: true,
		};

		const chips = buildContentFilterChips(state, onUpdateState);
		expect(chips.map((c) => c.label)).toEqual([
			'Search: "bayesian"',
			'Book',
			'Movie',
			'Quality (avg): 6–9',
			'Clarity (count) ≥ 3',
			'Include unrated',
		]);

		chips[0].remove();
		expect(onUpdateState).toHaveBeenLastCalledWith({ q: '' });

		chips[1].remove();
		expect(onUpdateState).toHaveBeenLastCalledWith({ types: ['MOVIE'] });

		chips[3].remove();
		expect(onUpdateState).toHaveBeenLastCalledWith({ ranges: [{ metric: 'CLARITY', min: 3 }] });

		chips[5].remove();
		expect(onUpdateState).toHaveBeenLastCalledWith({ unrated: false });
	});
});

describe('perspectiveRowRenderers', () => {
	it('stripHtmlToText removes tags, decodes entities, and collapses whitespace', () => {
		expect(stripHtmlToText(null)).toBe('');
		expect(stripHtmlToText(undefined)).toBe('');
		expect(
			stripHtmlToText(
				'<p>First&nbsp;line<br/>Second &amp; &lt;third&gt; &quot;quoted&quot; &#39;ok&#39;</p><p>Next</p>',
			),
		).toBe('First line Second & <third> "quoted" \'ok\' Next');
	});

	it('stripHtmlToText decodes each entity once, so escaped entities stay literal', () => {
		expect(stripHtmlToText('<p>&amp;lt;b&amp;gt; &amp;amp;</p>')).toBe('&lt;b&gt; &amp;');
	});

	it('getRowMetricValue reads standard fields and optional metricValues by index', () => {
		const row = makePerspectiveRow({
			quality: 8100,
			agreement: 6400,
			importance: 9000,
			confidence: 7200,
			metricValues: [5500, null],
		});

		expect(getRowMetricValue(row, 'QUALITY')).toBe(8100);
		expect(getRowMetricValue(row, 'AGREEMENT')).toBe(6400);
		expect(getRowMetricValue(row, 'IMPORTANCE')).toBe(9000);
		expect(getRowMetricValue(row, 'CONFIDENCE')).toBe(7200);
		expect(getRowMetricValue(row, 'CLARITY', 0)).toBe(5500);
		expect(getRowMetricValue(row, 'DEPTH', 1)).toBeNull();
		expect(getRowMetricValue(row, 'RIGOR')).toBeNull();
	});

	it('createOwnerCellRenderer renders "you" pill for own row and Private badge when private', () => {
		const renderOwn = createOwnerCellRenderer(() => 7);
		const ownPrivate = renderOwn({
			data: makePerspectiveRow({ userID: '7', privacy: 'PRIVATE' }),
		}) as HTMLElement;
		expect(ownPrivate.textContent).toContain('you');
		expect(ownPrivate.textContent).toContain('Private');
		expect(ownPrivate.querySelector('svg')).not.toBeNull();

		const otherPublic = renderOwn({
			data: makePerspectiveRow({ userID: '99', user: { id: '99', username: 'grace' }, privacy: 'PUBLIC' }),
		}) as HTMLElement;
		expect(otherPublic.textContent).toContain('grace');
		expect(otherPublic.textContent).not.toContain('you');
		expect(otherPublic.textContent).not.toContain('Private');
	});

	it('createReviewCellRenderer renders Charter excerpt with font-serif font-slot-cell or em-dash when empty', () => {
		const renderReview = createReviewCellRenderer();
		const populated = renderReview({
			data: makePerspectiveRow({ review: '<p>Compelling argument.</p>' }),
		}) as HTMLElement;
		const p = populated.querySelector('p');
		expect(p).not.toBeNull();
		expect(p?.classList.contains('font-serif')).toBe(true);
		expect(p?.classList.contains('font-slot-cell')).toBe(true);
		expect(p?.textContent).toBe('Compelling argument.');

		const empty = renderReview({
			data: makePerspectiveRow({ review: null, description: '' }),
		}) as HTMLElement;
		expect(empty.querySelector('p')).toBeNull();
		expect(empty.textContent).toBe('—');
	});
});
