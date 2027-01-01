import {
	DEFAULT_METRIC_COLUMNS,
	MAX_GATHER_ALL_COLUMNS,
	METRIC_DEFINITIONS,
	getAggregatorDefinition,
	isMetricAggregator,
	isNonFeelingMetric,
	type ContentMetricsScope,
	type MetricAggregator,
	type NonFeelingMetric,
	type PerspectiveMetric,
	type PerspectiveScope,
} from './registry';
import { searchScopesFor, type DataMode, type SearchScopeKey, type SortSpec } from '../gridUrlState';

export type PerspectivesTab = 'content' | 'perspectives';

export interface MetricRangeFilter {
	metric: PerspectiveMetric;
	min?: number;
	max?: number;
}

export interface PerspectivesUrlState {
	tab: PerspectivesTab;
	scope: ContentMetricsScope;
	pScope: PerspectiveScope | null;
	q: string;
	/** Which fields the rollup's search matches. */
	qFields: SearchScopeKey[];
	types: string[];
	cols: PerspectiveMetric[];
	aggs: Partial<Record<PerspectiveMetric, MetricAggregator>>;
	sort: string;
	dir: 'ASC' | 'DESC';
	pSort: string;
	pDir: 'ASC' | 'DESC';
	ranges: MetricRangeFilter[];
	unrated: boolean;
	contentId: string | null;
	contentName: string | null;
	/** 'all' asks the server to sort and filter; 'loaded' does both on the rows fetched. */
	mode: DataMode;
	size: number;
	/** Sorts after the primary one; Loaded mode only. */
	then: SortSpec[];
	/** Breakout columns the reader has hidden. */
	hide: string[];
}

export const PAGE_SIZES = [10, 25, 50];
/** URL value for "sorting cleared", distinct from no param (the default sort). */
const NO_SORT = 'none';

const VALID_CONTENT_TYPES = new Set([
	'YOUTUBE_VIDEO',
	'CLAIM',
	'BIBLE_PASSAGE',
	'MOVIE',
	'BOOK',
	'WEB_PAGE',
	'WEBSITE',
]);

const VALID_CONTENT_SORT_FIELDS = new Set(['CREATED_AT', 'NAME', 'UPDATED_AT']);
const VALID_PERSPECTIVE_SORT_FIELDS = new Set(['UPDATED_AT', 'CREATED_AT']);

/** Columns only the loaded rows can be sorted by; valid in Loaded mode alone. */
const LOADED_SORT_COLS = new Set(['contributors']);
const LOADED_PSORT_COLS = new Set(['content', 'owner', 'review', 'feelings']);

export const DEFAULT_PERSPECTIVES_URL_STATE: PerspectivesUrlState = {
	tab: 'content',
	scope: 'EVERYONE',
	pScope: null,
	q: '',
	qFields: searchScopesFor({ type: 'youtube_video' }),
	types: ['YOUTUBE_VIDEO'],
	cols: [...DEFAULT_METRIC_COLUMNS],
	aggs: {},
	sort: 'QUALITY',
	dir: 'DESC',
	pSort: 'UPDATED_AT',
	pDir: 'DESC',
	ranges: [],
	unrated: false,
	contentId: null,
	contentName: null,
	mode: 'all',
	size: 25,
	then: [],
	hide: [],
};

function parseThen(raw: string | null): SortSpec[] {
	return (raw ?? '').split(',').flatMap((part) => {
		const [col, dir] = part.split('.');
		return col && (dir === 'asc' || dir === 'desc') ? [{ col, dir }] : [];
	});
}

function parseDir(raw: string | null): 'ASC' | 'DESC' {
	return raw?.toUpperCase() === 'ASC' ? 'ASC' : 'DESC';
}

/** URL value for "type filter cleared", distinct from no `types` param (the default). */
const ALL_TYPES = 'all';

/** The Library type controls' filter shape: one comma list of lowercase values. */
export function typeFilters(types: readonly string[]): Record<string, string> {
	return types.length > 0 ? { type: types.join(',').toLowerCase() } : {};
}

/** The type filter for single perspectives: none while one item is picked, whatever its type. */
export function breakoutTypes(state: { types: string[]; contentId: string | null }): string[] | undefined {
	return state.contentId || state.types.length === 0 ? undefined : state.types;
}

function parseScopes(raw: string | null, types: string[]): SearchScopeKey[] {
	const available = searchScopesFor(typeFilters(types));
	const picked = new Set((raw ?? '').split(','));
	const selected = available.filter((s) => picked.has(s));
	return selected.length > 0 ? selected : available;
}

function parseTypes(raw: string | null): string[] {
	if (raw === ALL_TYPES) return [];
	if (!raw) return [...DEFAULT_PERSPECTIVES_URL_STATE.types];
	const seen = new Set<string>();
	const out: string[] = [];
	for (const part of raw.split(',')) {
		const norm = part.trim().toUpperCase();
		if (VALID_CONTENT_TYPES.has(norm) && !seen.has(norm)) {
			seen.add(norm);
			out.push(norm);
		}
	}
	return out.length > 0 ? out : [...DEFAULT_PERSPECTIVES_URL_STATE.types];
}

function parseCols(raw: string | null): PerspectiveMetric[] {
	if (!raw) return [...DEFAULT_METRIC_COLUMNS];
	const seen = new Set<NonFeelingMetric>();
	const out: PerspectiveMetric[] = [];
	for (const part of raw.split(',')) {
		const norm = part.trim().toUpperCase();
		if (!isNonFeelingMetric(norm) || seen.has(norm)) continue;
		seen.add(norm);
		out.push(norm);
		if (out.length >= MAX_GATHER_ALL_COLUMNS) break;
	}
	return out.length > 0 ? out : [...DEFAULT_METRIC_COLUMNS];
}

function parseSort(raw: string | null, loaded: boolean): string {
	if (raw === NO_SORT) return '';
	if (loaded && raw && LOADED_SORT_COLS.has(raw)) return raw;
	if (!raw) return DEFAULT_PERSPECTIVES_URL_STATE.sort;
	const norm = raw.trim().toUpperCase();
	if (VALID_CONTENT_SORT_FIELDS.has(norm) || isNonFeelingMetric(norm)) return norm;
	return DEFAULT_PERSPECTIVES_URL_STATE.sort;
}

function parsePSort(raw: string | null, loaded: boolean): string {
	if (raw === NO_SORT) return '';
	if (loaded && raw && LOADED_PSORT_COLS.has(raw)) return raw;
	if (!raw) return DEFAULT_PERSPECTIVES_URL_STATE.pSort;
	const norm = raw.trim().toUpperCase();
	if (VALID_PERSPECTIVE_SORT_FIELDS.has(norm) || isNonFeelingMetric(norm)) return norm;
	return DEFAULT_PERSPECTIVES_URL_STATE.pSort;
}

function parseBound(raw: string): number | undefined | null {
	const trimmed = raw.trim();
	if (trimmed === '') return undefined;
	const num = Number(trimmed);
	return Number.isFinite(num) ? num : null;
}

function parseRangeEntry(metricRaw: string, value: string): MetricRangeFilter | null {
	const metric = metricRaw.trim().toUpperCase();
	if (!isNonFeelingMetric(metric)) return null;
	const sep = value.indexOf('..');
	if (sep === -1) return null;
	const min = parseBound(value.slice(0, sep));
	const max = parseBound(value.slice(sep + 2));
	if (min === null || max === null) return null;
	if (min === undefined && max === undefined) return null;
	if (min !== undefined && max !== undefined && min > max) return null;
	const entry: MetricRangeFilter = { metric };
	if (min !== undefined) entry.min = min;
	if (max !== undefined) entry.max = max;
	return entry;
}

function toSearchParams(input: URLSearchParams | string): URLSearchParams {
	if (input instanceof URLSearchParams) return input;
	const qIdx = input.indexOf('?');
	return new URLSearchParams(qIdx >= 0 ? input.slice(qIdx + 1) : input);
}

/** Parses `/perspectives` query parameters into a normalized state object. */
export function parsePerspectivesUrl(params: URLSearchParams | string): PerspectivesUrlState {
	const sp = toSearchParams(params);
	const tabRaw = sp.get('tab');
	const scopeRaw = sp.get('scope')?.toUpperCase();
	const pScopeRaw = sp.get('pScope')?.toUpperCase();
	const unratedRaw = sp.get('unrated');
	const contentId = sp.get('contentId')?.trim() || null;
	const contentNameRaw = sp.get('contentName')?.trim() || null;
	const types = parseTypes(sp.get('types'));

	const aggs: Partial<Record<PerspectiveMetric, MetricAggregator>> = {};
	const rangeMap = new Map<PerspectiveMetric, MetricRangeFilter>();

	for (const [key, value] of sp.entries()) {
		if (key.startsWith('agg.')) {
			const metric = key.slice(4).trim().toUpperCase();
			const agg = value.trim().toUpperCase();
			if (isNonFeelingMetric(metric) && isMetricAggregator(agg) && agg !== 'AVG') {
				aggs[metric] = agg;
			}
		} else if (key.startsWith('r.')) {
			const parsed = parseRangeEntry(key.slice(2), value);
			if (parsed) rangeMap.set(parsed.metric, parsed);
		}
	}

	const fittedRanges = [...rangeMap.values()].flatMap((r) => {
		const fit = fitRangeToAggregator(r, aggregatorFor({ aggs }, r.metric));
		return fit ? [fit] : [];
	});

	return {
		tab: tabRaw === 'perspectives' ? 'perspectives' : 'content',
		scope: scopeRaw === 'MINE' ? 'MINE' : 'EVERYONE',
		pScope: pScopeRaw === 'MINE' || pScopeRaw === 'PUBLIC' ? pScopeRaw : null,
		q: sp.get('q') ?? '',
		qFields: parseScopes(sp.get('qf'), types),
		types,
		cols: parseCols(sp.get('cols')),
		aggs,
		sort: parseSort(sp.get('sort'), sp.get('mode') === 'loaded'),
		dir: parseDir(sp.get('dir')),
		pSort: parsePSort(sp.get('pSort'), sp.get('mode') === 'loaded'),
		pDir: parseDir(sp.get('pDir')),
		ranges: fittedRanges,
		unrated: unratedRaw === '1' || unratedRaw === 'true',
		contentId,
		contentName: contentId ? contentNameRaw : null,
		mode: sp.get('mode') === 'loaded' ? 'loaded' : 'all',
		size: PAGE_SIZES.includes(Number(sp.get('size'))) ? Number(sp.get('size')) : DEFAULT_PERSPECTIVES_URL_STATE.size,
		then: parseThen(sp.get('then')),
		hide: sp.get('hide')?.split(',').filter(Boolean) ?? [],
	};
}

function isDefaultCols(cols: readonly PerspectiveMetric[]): boolean {
	return cols.length === DEFAULT_METRIC_COLUMNS.length && cols.every((c, i) => c === DEFAULT_METRIC_COLUMNS[i]);
}

/** Builds deterministic URLSearchParams from state, omitting default values. */
export function serializePerspectivesParams(state: PerspectivesUrlState): URLSearchParams {
	const sp = new URLSearchParams();

	if (state.tab !== DEFAULT_PERSPECTIVES_URL_STATE.tab) sp.set('tab', state.tab);
	if (state.scope !== DEFAULT_PERSPECTIVES_URL_STATE.scope) sp.set('scope', state.scope);
	if (state.pScope !== null) sp.set('pScope', state.pScope);
	if (state.q !== '') sp.set('q', state.q);
	const types = state.types.join(',') || ALL_TYPES;
	if (types !== DEFAULT_PERSPECTIVES_URL_STATE.types.join(',')) sp.set('types', types);
	const scopes = searchScopesFor(typeFilters(state.types));
	const picked = scopes.filter((s) => state.qFields.includes(s));
	if (picked.length > 0 && picked.length < scopes.length) sp.set('qf', picked.join(','));
	if (!isDefaultCols(state.cols)) sp.set('cols', state.cols.join(','));

	for (const def of METRIC_DEFINITIONS) {
		const agg = state.aggs[def.metric];
		if (agg && agg !== 'AVG') sp.set(`agg.${def.metric}`, agg);
	}

	if (state.sort !== DEFAULT_PERSPECTIVES_URL_STATE.sort) sp.set('sort', state.sort || NO_SORT);
	if (state.dir !== DEFAULT_PERSPECTIVES_URL_STATE.dir) sp.set('dir', state.dir);
	if (state.pSort !== DEFAULT_PERSPECTIVES_URL_STATE.pSort) sp.set('pSort', state.pSort || NO_SORT);
	if (state.pDir !== DEFAULT_PERSPECTIVES_URL_STATE.pDir) sp.set('pDir', state.pDir);

	const rangeByMetric = new Map<PerspectiveMetric, MetricRangeFilter>();
	for (const r of state.ranges) {
		const fit = fitRangeToAggregator(r, aggregatorFor(state, r.metric));
		if (fit) rangeByMetric.set(r.metric, fit);
	}
	for (const def of METRIC_DEFINITIONS) {
		const r = rangeByMetric.get(def.metric);
		if (r) sp.set(`r.${r.metric}`, `${r.min ?? ''}..${r.max ?? ''}`);
	}

	if (state.unrated) sp.set('unrated', '1');
	if (state.mode !== DEFAULT_PERSPECTIVES_URL_STATE.mode) sp.set('mode', state.mode);
	if (state.size !== DEFAULT_PERSPECTIVES_URL_STATE.size) sp.set('size', String(state.size));
	if (state.then.length > 0) sp.set('then', state.then.map((s) => `${s.col}.${s.dir}`).join(','));
	if (state.hide.length > 0) sp.set('hide', state.hide.join(','));
	if (state.contentId) {
		sp.set('contentId', state.contentId);
		if (state.contentName) sp.set('contentName', state.contentName);
	}

	return sp;
}

/** Serializes state to `/perspectives` or `/perspectives?...`, omitting defaults. */
export function serializePerspectivesUrl(state: PerspectivesUrlState): string {
	const qs = serializePerspectivesParams(state).toString();
	return qs ? `/perspectives?${qs}` : '/perspectives';
}

/** Returns the active aggregator for a metric column, defaulting to AVG. */
export function aggregatorFor(state: Pick<PerspectivesUrlState, 'aggs'>, metric: PerspectiveMetric): MetricAggregator {
	return state.aggs[metric] ?? 'AVG';
}

/**
 * The range as the aggregator can filter it, or null when nothing is left. Ratings sit on 0-10;
 * counts are whole and not negative. Every bound is checked, so one bad bound drops the range.
 */
export function fitRangeToAggregator(range: MetricRangeFilter, agg: MetricAggregator): MetricRangeFilter | null {
	const { min, max } = range;
	if (min === undefined && max === undefined) return null;
	const unit = getAggregatorDefinition(agg).unit;
	const onScale = (bound: number) =>
		unit === 'count' ? Number.isInteger(bound) && bound >= 0 : bound >= 0 && bound <= 10;
	if (min !== undefined && !onScale(min)) return null;
	if (max !== undefined && !onScale(max)) return null;
	if (min !== undefined && max !== undefined && min > max) return null;
	return { ...range };
}

/**
 * The ranges that survive new aggregators. A range is kept only while its metric stays on the
 * same unit: a count bound read as a rating (or back) means something else.
 */
export function rangesAfterAggregatorChange(
	state: Pick<PerspectivesUrlState, 'aggs' | 'ranges'>,
	nextAggs: PerspectivesUrlState['aggs'],
): MetricRangeFilter[] {
	const unitOf = (aggs: PerspectivesUrlState['aggs'], metric: PerspectiveMetric) =>
		getAggregatorDefinition(aggregatorFor({ aggs }, metric)).unit;
	return state.ranges.filter((r) => unitOf(state.aggs, r.metric) === unitOf(nextAggs, r.metric));
}

/**
 * The ranges that can be applied to single perspectives. A count or standard deviation bound
 * describes a group of ratings, so it has no meaning for one row.
 */
export function rowValueRanges(state: Pick<PerspectivesUrlState, 'aggs' | 'ranges'>): MetricRangeFilter[] {
	return state.ranges.filter((r) => !['COUNT', 'STDDEV'].includes(aggregatorFor(state, r.metric)));
}

/** The parts of a rollup row a drill-down reads. */
export interface DrillDownRow {
	contributors: number;
	minePrivacy: 'PUBLIC' | 'PRIVATE' | null;
	content: { id: string; name: string; displayTitle?: string | null };
}

/**
 * Opens a row's perspectives: Public, unless the only one to show is the viewer's private one.
 * `contributors` counts public perspectives under Everyone, and the viewer's own under Mine.
 */
export function drillDownPatch(row: DrillDownRow, scope: ContentMetricsScope): Partial<PerspectivesUrlState> {
	const onlyOwnPrivate = row.minePrivacy === 'PRIVATE' && row.contributors <= (scope === 'MINE' ? 1 : 0);
	return {
		tab: 'perspectives',
		contentId: row.content.id,
		contentName: row.content.displayTitle || row.content.name,
		pScope: onlyOwnPrivate ? 'MINE' : 'PUBLIC',
		q: '',
	};
}

export const BACK_TO_CONTENT_PATCH: Partial<PerspectivesUrlState> = {
	tab: 'content',
	contentId: null,
	contentName: null,
	pScope: null,
};
