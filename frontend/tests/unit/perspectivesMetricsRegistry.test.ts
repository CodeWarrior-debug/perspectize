import { describe, it, expect } from 'vitest';
import {
	AGGREGATOR_CHIP_RESERVE_PX,
	AGGREGATOR_DEFINITIONS,
	CONTESTED_STDDEV_STORAGE,
	DEFAULT_METRIC_COLUMNS,
	LOW_SAMPLE_THRESHOLD,
	MAX_COLUMNS,
	MAX_GATHER_ALL_COLUMNS,
	METRIC_DEFINITIONS,
	PERSPECTIVES_FIXED_COLUMNS_WIDTH_PX,
	PERSPECTIVES_GRID_CONTAINER_WIDTH_PX,
	displayToStorageBound,
	fitsPerspectivesGridBudget,
	formatMetricValue,
	formatRating,
	getAggregatorDefinition,
	getMetricDefinition,
	isContested,
	metricColumnMinWidth,
	perspectivesGridMinWidth,
	storageToDisplayBound,
} from '#lib/utils/perspectivesMetrics/registry.js';
import {
	DEFAULT_PERSPECTIVES_URL_STATE,
	aggregatorFor,
	parsePerspectivesUrl,
	rangesAfterAggregatorChange,
	serializePerspectivesParams,
	serializePerspectivesUrl,
	type PerspectivesUrlState,
} from '#lib/utils/perspectivesMetrics/urlState.js';
import { headerMinWidth } from '#lib/utils/grid-header-width.js';

describe('perspectivesMetrics registry', () => {
	it('defines the 12 non-feeling dimensions in exact order (4 standard then 8 optional)', () => {
		expect(METRIC_DEFINITIONS).toHaveLength(12);
		expect(METRIC_DEFINITIONS.map((m) => m.metric)).toEqual([
			'QUALITY',
			'AGREEMENT',
			'IMPORTANCE',
			'CONFIDENCE',
			'ORIGINALITY',
			'CLARITY',
			'DEPTH',
			'ENTERTAINMENT',
			'RIGOR',
			'RELEVANCE',
			'BIAS',
			'ACTIONABILITY',
		]);
		expect(METRIC_DEFINITIONS.slice(0, 4).every((m) => m.kind === 'STANDARD')).toBe(true);
		expect(METRIC_DEFINITIONS.slice(4).every((m) => m.kind === 'OPTIONAL')).toBe(true);
		for (const def of METRIC_DEFINITIONS) {
			expect(def.id).toBe(def.metric.toLowerCase());
			expect(def.label.length).toBeGreaterThan(0);
			expect(def.gloss.length).toBeGreaterThan(0);
			expect(getMetricDefinition(def.metric)).toBe(def);
		}
		expect(getMetricDefinition('FEELING')).toBeUndefined();
	});

	it('defines expected constants and 6 aggregators (no SUM)', () => {
		expect(DEFAULT_METRIC_COLUMNS).toEqual(['QUALITY', 'AGREEMENT', 'IMPORTANCE', 'CONFIDENCE']);
		expect(MAX_GATHER_ALL_COLUMNS).toBe(8);
		expect(MAX_COLUMNS).toBe(12);
		expect(CONTESTED_STDDEV_STORAGE).toBe(2500);
		expect(LOW_SAMPLE_THRESHOLD).toBe(3);

		expect(AGGREGATOR_DEFINITIONS).toHaveLength(6);
		expect(AGGREGATOR_DEFINITIONS.map((a) => a.aggregator)).toEqual(['AVG', 'MEDIAN', 'COUNT', 'STDDEV', 'MIN', 'MAX']);
		expect(getAggregatorDefinition('AVG').chip).toBe('avg');
		expect(getAggregatorDefinition('STDDEV').chip).toBe('std dev');
		expect(getAggregatorDefinition('COUNT').unit).toBe('count');
	});

	it('formats ratings and metric cell values per aggregator', () => {
		expect(formatRating(7500)).toBe('7.5');
		expect(formatRating(0)).toBe('0.0');
		expect(formatRating(10000)).toBe('10.0');

		expect(formatMetricValue('AVG', null)).toBe('—');
		expect(formatMetricValue('AVG', undefined)).toBe('—');
		expect(formatMetricValue('AVG', Number.NaN)).toBe('—');
		expect(formatMetricValue('AVG', 8250)).toBe('8.3');
		expect(formatMetricValue('MEDIAN', 7000)).toBe('7.0');
		expect(formatMetricValue('MIN', 1500)).toBe('1.5');
		expect(formatMetricValue('MAX', 9900)).toBe('9.9');
		expect(formatMetricValue('STDDEV', 2500)).toBe('2.50');
		expect(formatMetricValue('STDDEV', 1234)).toBe('1.23');
		expect(formatMetricValue('COUNT', 14)).toBe('14');
		expect(formatMetricValue('COUNT', 14.4)).toBe('14');
	});

	it('converts display and storage bounds without scaling COUNT', () => {
		expect(displayToStorageBound('COUNT', 5)).toBe(5);
		expect(storageToDisplayBound('COUNT', 5)).toBe(5);

		expect(displayToStorageBound('AVG', 7.5)).toBe(7500);
		expect(displayToStorageBound('MEDIAN', 6.25)).toBe(6250);
		expect(displayToStorageBound('STDDEV', 2.5)).toBe(2500);
		expect(storageToDisplayBound('AVG', 7500)).toBe(7.5);
		expect(storageToDisplayBound('STDDEV', 2500)).toBe(2.5);
	});

	it('detects contested spreads only when n >= 2 and stddev >= 2500', () => {
		expect(isContested(3000, 1)).toBe(false);
		expect(isContested(3000, 0)).toBe(false);
		expect(isContested(null, 5)).toBe(false);
		expect(isContested(undefined, 5)).toBe(false);
		expect(isContested(2499, 5)).toBe(false);
		expect(isContested(2500, 2)).toBe(true);
		expect(isContested(3100, 10)).toBe(true);
	});

	it('keeps default 4 metric columns + Perspectize(48) + Item(240) + Type(110) within 1212px', () => {
		expect(PERSPECTIVES_FIXED_COLUMNS_WIDTH_PX).toBe(
			50 +
				220 +
				headerMinWidth('Type', { sortable: false }) +
				headerMinWidth('Perspectives', { filter: false, sortable: false }),
		);
		for (const def of METRIC_DEFINITIONS) {
			expect(metricColumnMinWidth(def.label)).toBe(Math.max(headerMinWidth(def.label), AGGREGATOR_CHIP_RESERVE_PX));
		}
		expect(perspectivesGridMinWidth(DEFAULT_METRIC_COLUMNS)).toBeLessThanOrEqual(PERSPECTIVES_GRID_CONTAINER_WIDTH_PX);
		expect(fitsPerspectivesGridBudget(DEFAULT_METRIC_COLUMNS)).toBe(true);
	});
});

describe('perspectivesMetrics urlState', () => {
	it('parses empty params to defaults and serializes defaults to clean /perspectives', () => {
		const parsed = parsePerspectivesUrl(new URLSearchParams(''));
		expect(parsed).toEqual(DEFAULT_PERSPECTIVES_URL_STATE);
		expect(serializePerspectivesUrl(parsed)).toBe('/perspectives');
		expect(serializePerspectivesParams(parsed).toString()).toBe('');
		expect(aggregatorFor(parsed, 'QUALITY')).toBe('AVG');
	});

	it('round-trips every non-default parameter deterministically', () => {
		const state: PerspectivesUrlState = {
			tab: 'perspectives',
			scope: 'MINE',
			pScope: 'PUBLIC',
			q: 'bayesian',
			qFields: ['channel'],
			types: ['MOVIE', 'BOOK'],
			cols: ['QUALITY', 'CLARITY', 'RIGOR'],
			aggs: { QUALITY: 'MEDIAN', CLARITY: 'COUNT', RIGOR: 'STDDEV' },
			sort: 'CLARITY',
			dir: 'ASC',
			pSort: 'RIGOR',
			pDir: 'ASC',
			ranges: [
				{ metric: 'QUALITY', min: 6, max: 9 },
				{ metric: 'CLARITY', min: 3 },
				{ metric: 'RIGOR', max: 2.5 },
			],
			unrated: true,
			contentId: '42',
			contentName: 'Inception',
			mode: 'loaded',
			size: 50,
			then: [{ col: 'item', dir: 'asc' }],
			hide: ['owner'],
		};

		const url = serializePerspectivesUrl(state);
		expect(url.startsWith('/perspectives?')).toBe(true);

		const qs = serializePerspectivesParams(state);
		const reparsed = parsePerspectivesUrl(new URLSearchParams(qs.toString()));
		expect(reparsed).toEqual(state);
		expect(parsePerspectivesUrl(url)).toEqual(state);
		expect(aggregatorFor(reparsed, 'QUALITY')).toBe('MEDIAN');
		expect(aggregatorFor(reparsed, 'AGREEMENT')).toBe('AVG');
	});

	it('encodes ranges cleanly as r.METRIC=min..max, open-ended bounds, and raw counts', () => {
		const url = serializePerspectivesUrl({
			...DEFAULT_PERSPECTIVES_URL_STATE,
			aggs: { QUALITY: 'COUNT', CLARITY: 'AVG' },
			ranges: [
				{ metric: 'QUALITY', min: 2, max: 10 },
				{ metric: 'AGREEMENT', min: 6 },
				{ metric: 'IMPORTANCE', max: 5 },
			],
		});
		expect(url).toContain('r.QUALITY=2..10');
		expect(url).toContain('r.AGREEMENT=6..');
		expect(url).toContain('r.IMPORTANCE=..5');
		// Default AVG aggregator override is omitted.
		expect(url).not.toContain('agg.CLARITY');
		expect(url).toContain('agg.QUALITY=COUNT');
	});

	it('deduplicates cols, caps at MAX_GATHER_ALL_COLUMNS, and drops invalid values', () => {
		const params = new URLSearchParams(
			'cols=quality,FEELING,bogus,QUALITY,agreement,importance,confidence,originality,clarity,depth,entertainment,rigor&types=movie,BOGUS,movie,book&agg.QUALITY=SUM&agg.DEPTH=min&r.QUALITY=9..5&r.CLARITY=nope&r.DEPTH=4..8&sort=BOGUS&pSort=CREATED_AT&dir=up',
		);
		const parsed = parsePerspectivesUrl(params);
		expect(parsed.cols).toHaveLength(MAX_GATHER_ALL_COLUMNS);
		expect(parsed.cols).toEqual([
			'QUALITY',
			'AGREEMENT',
			'IMPORTANCE',
			'CONFIDENCE',
			'ORIGINALITY',
			'CLARITY',
			'DEPTH',
			'ENTERTAINMENT',
		]);
		expect(parsed.types).toEqual(['MOVIE', 'BOOK']);
		expect(parsed.aggs).toEqual({ DEPTH: 'MIN' });
		expect(parsed.ranges).toEqual([{ metric: 'DEPTH', min: 4, max: 8 }]);
		expect(parsed.sort).toBe('QUALITY');
		expect(parsed.pSort).toBe('CREATED_AT');
		expect(parsed.dir).toBe('DESC');
	});

	it('drops range bounds off their aggregator scale, whichever parameter comes first', () => {
		const parsed = parsePerspectivesUrl(
			new URLSearchParams(
				'r.QUALITY=20..&agg.QUALITY=COUNT&r.AGREEMENT=50..&r.DEPTH=-1..3&r.CLARITY=2.5..&agg.CLARITY=COUNT&r.IMPORTANCE=0..10',
			),
		);
		expect(parsed.ranges).toEqual([
			{ metric: 'QUALITY', min: 20 },
			{ metric: 'IMPORTANCE', min: 0, max: 10 },
		]);
	});

	it('keeps a range only while its aggregator stays on the same unit', () => {
		const state = {
			aggs: { QUALITY: 'COUNT', CLARITY: 'MEDIAN' } as const,
			ranges: [
				{ metric: 'QUALITY' as const, min: 20 },
				{ metric: 'CLARITY' as const, min: 6 },
				{ metric: 'DEPTH' as const, max: 5 },
			],
		};
		// QUALITY goes COUNT -> AVG (unit flips, range goes); CLARITY MEDIAN -> AVG stays a rating.
		expect(rangesAfterAggregatorChange(state, { CLARITY: 'MEDIAN' })).toEqual([
			{ metric: 'CLARITY', min: 6 },
			{ metric: 'DEPTH', max: 5 },
		]);
	});

	it('falls back to DEFAULT_METRIC_COLUMNS when cols has only invalid entries', () => {
		const parsed = parsePerspectivesUrl(new URLSearchParams('cols=FEELING,NOPE'));
		expect(parsed.cols).toEqual([...DEFAULT_METRIC_COLUMNS]);
	});

	it('omits contentName when contentId is absent', () => {
		const parsed = parsePerspectivesUrl(new URLSearchParams('contentName=Orphan'));
		expect(parsed.contentId).toBeNull();
		expect(parsed.contentName).toBeNull();
	});
});
