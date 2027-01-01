import { headerMinWidth } from '#lib/utils/grid-header-width.js';

export type PerspectiveMetric =
	| 'QUALITY'
	| 'AGREEMENT'
	| 'IMPORTANCE'
	| 'CONFIDENCE'
	| 'ORIGINALITY'
	| 'CLARITY'
	| 'DEPTH'
	| 'ENTERTAINMENT'
	| 'RIGOR'
	| 'RELEVANCE'
	| 'BIAS'
	| 'ACTIONABILITY'
	| 'FEELING';

export type NonFeelingMetric = Exclude<PerspectiveMetric, 'FEELING'>;

export type MetricAggregator = 'COUNT' | 'AVG' | 'MEDIAN' | 'MIN' | 'MAX' | 'STDDEV';

export type ContentMetricsScope = 'EVERYONE' | 'MINE';

export type PerspectiveScope = 'MINE' | 'PUBLIC';

export type MetricKind = 'STANDARD' | 'OPTIONAL';

export interface MetricDefinition {
	metric: NonFeelingMetric;
	id: string;
	label: string;
	kind: MetricKind;
	gloss: string;
}

export const METRIC_DEFINITIONS: readonly MetricDefinition[] = [
	{
		metric: 'QUALITY',
		id: 'quality',
		label: 'Quality',
		kind: 'STANDARD',
		gloss: 'How well made is this?',
	},
	{
		metric: 'AGREEMENT',
		id: 'agreement',
		label: 'Agreement',
		kind: 'STANDARD',
		gloss: 'Do you agree with it?',
	},
	{
		metric: 'IMPORTANCE',
		id: 'importance',
		label: 'Importance',
		kind: 'STANDARD',
		gloss: 'How much does this matter?',
	},
	{
		metric: 'CONFIDENCE',
		id: 'confidence',
		label: 'Confidence',
		kind: 'STANDARD',
		gloss: 'How sure are you?',
	},
	{
		metric: 'ORIGINALITY',
		id: 'originality',
		label: 'Originality',
		kind: 'OPTIONAL',
		gloss: 'How fresh is the take?',
	},
	{
		metric: 'CLARITY',
		id: 'clarity',
		label: 'Clarity',
		kind: 'OPTIONAL',
		gloss: 'Is it easy to follow?',
	},
	{
		metric: 'DEPTH',
		id: 'depth',
		label: 'Depth',
		kind: 'OPTIONAL',
		gloss: 'How deep does it go?',
	},
	{
		metric: 'ENTERTAINMENT',
		id: 'entertainment',
		label: 'Entertainment',
		kind: 'OPTIONAL',
		gloss: 'How fun was it?',
	},
	{
		metric: 'RIGOR',
		id: 'rigor',
		label: 'Rigor',
		kind: 'OPTIONAL',
		gloss: 'Is it well-argued?',
	},
	{
		metric: 'RELEVANCE',
		id: 'relevance',
		label: 'Relevance',
		kind: 'OPTIONAL',
		gloss: 'Does it matter now?',
	},
	{
		metric: 'BIAS',
		id: 'bias',
		label: 'Bias',
		kind: 'OPTIONAL',
		gloss: 'How slanted is it?',
	},
	{
		metric: 'ACTIONABILITY',
		id: 'actionability',
		label: 'Actionability',
		kind: 'OPTIONAL',
		gloss: 'Can you do something with this?',
	},
] as const;

export const DEFAULT_METRIC_COLUMNS: readonly NonFeelingMetric[] = [
	'QUALITY',
	'AGREEMENT',
	'IMPORTANCE',
	'CONFIDENCE',
] as const;

export const MAX_GATHER_ALL_COLUMNS = 8;
export const MAX_COLUMNS = 12;
export const CONTESTED_STDDEV_STORAGE = 2500;
export const LOW_SAMPLE_THRESHOLD = 3;

export interface AggregatorDefinition {
	aggregator: MetricAggregator;
	label: string;
	chip: string;
	describe: string;
	unit: 'rating' | 'count';
}

export const AGGREGATOR_DEFINITIONS: readonly AggregatorDefinition[] = [
	{
		aggregator: 'AVG',
		label: 'Average',
		chip: 'avg',
		describe: 'Mean of the ratings given.',
		unit: 'rating',
	},
	{
		aggregator: 'MEDIAN',
		label: 'Median',
		chip: 'median',
		describe: 'Middle rating, resistant to outliers.',
		unit: 'rating',
	},
	{
		aggregator: 'COUNT',
		label: 'Count',
		chip: 'count',
		describe: 'How many people rated this measure.',
		unit: 'count',
	},
	{
		aggregator: 'STDDEV',
		label: 'Std dev',
		chip: 'std dev',
		describe: 'Spread across ratings (population SD, needs at least 2).',
		unit: 'rating',
	},
	{
		aggregator: 'MIN',
		label: 'Minimum',
		chip: 'min',
		describe: 'Lowest rating given.',
		unit: 'rating',
	},
	{
		aggregator: 'MAX',
		label: 'Maximum',
		chip: 'max',
		describe: 'Highest rating given.',
		unit: 'rating',
	},
] as const;

const METRIC_MAP = new Map<string, MetricDefinition>(METRIC_DEFINITIONS.map((def) => [def.metric, def]));
const AGGREGATOR_MAP = new Map<string, AggregatorDefinition>(
	AGGREGATOR_DEFINITIONS.map((def) => [def.aggregator, def]),
);

export function isNonFeelingMetric(value: string): value is NonFeelingMetric {
	return METRIC_MAP.has(value);
}

export function getMetricDefinition(metric: string): MetricDefinition | undefined {
	return METRIC_MAP.get(metric);
}

export function isMetricAggregator(value: string): value is MetricAggregator {
	return AGGREGATOR_MAP.has(value);
}

export function getAggregatorDefinition(agg: MetricAggregator): AggregatorDefinition {
	return AGGREGATOR_MAP.get(agg)!;
}

/** Whether a filter bound is on its unit's scale: ratings 0-10, counts whole and not negative. */
export function isBoundOnScale(unit: AggregatorDefinition['unit'], value: number): boolean {
	return unit === 'count' ? Number.isInteger(value) && value >= 0 : value >= 0 && value <= 10;
}

/** Formats a single 0-10000 storage rating on the 0.0-10.0 display scale. */
export function formatRating(storage: number): string {
	return (storage / 1000).toFixed(1);
}

/** Formats an aggregated metric cell value according to its aggregator unit and precision. */
export function formatMetricValue(agg: MetricAggregator, storage: number | null | undefined): string {
	if (storage == null || !Number.isFinite(storage)) return '—';
	if (agg === 'COUNT') return String(Math.round(storage));
	if (agg === 'STDDEV') return (storage / 1000).toFixed(2);
	return (storage / 1000).toFixed(1);
}

/** Converts a display-unit filter bound into the backend storage bound (counts stay raw). */
export function displayToStorageBound(agg: MetricAggregator, displayValue: number): number {
	return agg === 'COUNT' ? displayValue : Math.round(displayValue * 1000);
}

/** Converts a backend storage filter bound back into display units (counts stay raw). */
export function storageToDisplayBound(agg: MetricAggregator, storageValue: number): number {
	return agg === 'COUNT' ? storageValue : storageValue / 1000;
}

/** True when at least two ratings exist and their population SD reaches the contested threshold. */
export function isContested(stddevStorage: number | null | undefined, n: number): boolean {
	return n >= 2 && stddevStorage != null && stddevStorage >= CONTESTED_STDDEV_STORAGE;
}

/** Width the aggregator chip under a metric name needs (e.g. "std dev ▾", "median ▾"). */
export const AGGREGATOR_CHIP_RESERVE_PX = 62;

export const PERSPECTIVES_GRID_CONTAINER_WIDTH_PX = 1212;
export const PERSPECTIVES_FIXED_COLUMNS_WIDTH_PX =
	50 +
	220 +
	headerMinWidth('Type', { sortable: false }) +
	headerMinWidth('Perspectives', { filter: false, sortable: false });

/** Minimum column width in px for a metric header: the name with sort and filter, or the chip below. */
export function metricColumnMinWidth(label: string): number {
	return Math.max(headerMinWidth(label), AGGREGATOR_CHIP_RESERVE_PX);
}

/** Total minimum grid width in px for the fixed columns plus the given metric columns. */
export function perspectivesGridMinWidth(metrics: readonly NonFeelingMetric[] = DEFAULT_METRIC_COLUMNS): number {
	return metrics.reduce((sum, metric) => {
		const def = getMetricDefinition(metric);
		return sum + metricColumnMinWidth(def?.label ?? metric);
	}, PERSPECTIVES_FIXED_COLUMNS_WIDTH_PX);
}

/** True when the fixed columns plus the given metrics fit inside the 1212px grid container. */
export function fitsPerspectivesGridBudget(metrics: readonly NonFeelingMetric[] = DEFAULT_METRIC_COLUMNS): boolean {
	return perspectivesGridMinWidth(metrics) <= PERSPECTIVES_GRID_CONTAINER_WIDTH_PX;
}
