import { describe, expect, it, vi } from 'vitest';
import { stripHtmlToText } from '#lib/components/perspectives/perspectiveRowRenderers.js';
import { syncGridFilters } from '#lib/components/perspectives/gridFilters.js';
import { keepPreviousWhen } from '#lib/queries/metrics/keepPrevious.js';
import { parsePerspectivesUrl } from '#lib/utils/perspectivesMetrics/urlState.js';
import { rowValueRanges } from '#lib/utils/perspectivesMetrics/urlState.js';

describe('stripHtmlToText numeric entities', () => {
	it('decodes decimal and hex entities', () => {
		expect(stripHtmlToText('the &#34;big dogs&#34; &#x2014; it&#39;s')).toBe('the "big dogs" \u2014 it\'s');
	});

	it('decodes only once and leaves out-of-range code points alone', () => {
		expect(stripHtmlToText('&amp;#34; &#99999999;')).toBe('&#34; &#99999999;');
	});
});

describe('rowValueRanges (ranges that apply to single perspectives)', () => {
	it('keeps rating-valued ranges and drops count and std dev ranges', () => {
		const state = parsePerspectivesUrl(
			'?agg.QUALITY=COUNT&agg.AGREEMENT=STDDEV&agg.IMPORTANCE=MEDIAN&r.QUALITY=1..&r.AGREEMENT=1..&r.IMPORTANCE=5..&r.CONFIDENCE=..8',
		);
		expect(rowValueRanges(state).map((r) => r.metric)).toEqual(['IMPORTANCE', 'CONFIDENCE']);
	});
});

describe('syncGridFilters (header filters to the URL)', () => {
	/** A grid API whose filter model is fixed; the sync only reads it. */
	const apiWith = (model: Record<string, unknown>) =>
		({ getFilterModel: () => model }) as unknown as Parameters<typeof syncGridFilters>[0];

	it('leaves a range on a metric the grid does not show alone, whatever its aggregator', () => {
		const onUpdateState = vi.fn();
		syncGridFilters(
			apiWith({}),
			{ types: null, ranges: [{ metric: 'QUALITY', min: 20 }], shown: ['AGREEMENT'] },
			onUpdateState,
		);
		expect(onUpdateState).not.toHaveBeenCalled();
	});

	it('hands a typed bound to the URL, so that parsing can reject it', () => {
		const onUpdateState = vi.fn();
		syncGridFilters(
			apiWith({ QUALITY: { filterType: 'number', type: 'greaterThanOrEqual', filter: 50 } }),
			{ types: null, ranges: [], shown: ['QUALITY'] },
			onUpdateState,
		);
		expect(onUpdateState).toHaveBeenCalledWith({ ranges: [{ metric: 'QUALITY', min: 50 }] });
	});
});

describe('keepPreviousWhen', () => {
	const previous = { rows: 1 };
	const query = (variables: Record<string, unknown>) => ({ queryKey: ['metrics', 'list', variables] });

	it('keeps the previous page while the same viewer and scope refetch', () => {
		const keep = keepPreviousWhen({ viewerId: 'u1', scope: 'MINE' });
		expect(keep(previous, query({ viewerId: 'u1', scope: 'MINE', first: 25 }))).toBe(previous);
	});

	it('drops it when the viewer or scope differs, or there is no previous query', () => {
		const keep = keepPreviousWhen({ viewerId: 'u2', scope: 'MINE' });
		expect(keep(previous, query({ viewerId: 'u1', scope: 'MINE' }))).toBeUndefined();
		expect(keep(previous, query({ viewerId: 'u2', scope: 'EVERYONE' }))).toBeUndefined();
		expect(keep(previous, undefined)).toBeUndefined();
	});
});
