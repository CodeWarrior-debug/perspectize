import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
	AGGREGATOR_DEFINITIONS,
	LOW_SAMPLE_THRESHOLD,
	MAX_COLUMNS,
	MAX_GATHER_ALL_COLUMNS,
	METRIC_DEFINITIONS,
} from '#lib/utils/perspectivesMetrics/registry.js';
import { LIST_CONTENT_METRICS, LIST_PERSPECTIVES_PAGE } from '#lib/queries/metrics/index.js';
import { validateAgainstSchema } from '../helpers/schemaValidation';

const goSource = readFileSync(
	resolve(process.cwd(), '..', 'backend/internal/core/domain/perspective_metrics.go'),
	'utf8',
);

function extractGoConstNumber(name: string): number {
	const match = goSource.match(new RegExp(`${name}\\s*=\\s*(\\d+)`));
	if (!match) throw new Error(`Constant ${name} not found in perspective_metrics.go`);
	return Number(match[1]);
}

describe('perspectivesMetrics backend sync', () => {
	it('matches all 12 standard and optional dimensions and custom_fields keys in perspective_metrics.go', () => {
		const metricConstMatches = [
			...goSource.matchAll(/PerspectiveMetric\w+\s+PerspectiveMetric\s*=\s*"([A-Z_]+)"/g),
		].map((m) => m[1]);
		expect(metricConstMatches).toContain('FEELING');
		expect(metricConstMatches.filter((m) => m !== 'FEELING')).toEqual(
			METRIC_DEFINITIONS.map((d) => d.metric),
		);

		const standardEntries = [
			...goSource.matchAll(/PerspectiveMetric\w+:\s*standardMetricDef\(PerspectiveMetric(\w+)\)/g),
		].map((m) => m[1].toUpperCase());
		expect(standardEntries).toEqual(
			METRIC_DEFINITIONS.filter((d) => d.kind === 'STANDARD').map((d) => d.metric),
		);

		const optionalEntries = [
			...goSource.matchAll(/PerspectiveMetric\w+:\s*optionalMetricDef\(PerspectiveMetric(\w+),\s*"([^"]+)"\)/g),
		].map((m) => ({ metric: m[1].toUpperCase(), key: m[2] }));
		expect(optionalEntries).toEqual(
			METRIC_DEFINITIONS.filter((d) => d.kind === 'OPTIONAL').map((d) => ({ metric: d.metric, key: d.id })),
		);
	});

	it('matches all 6 MetricAggregator values in perspective_metrics.go (no SUM)', () => {
		const aggMatches = [...goSource.matchAll(/MetricAggregator\w+\s+MetricAggregator\s*=\s*"([A-Z_]+)"/g)].map(
			(m) => m[1],
		);
		expect(aggMatches).not.toContain('SUM');
		expect(new Set(aggMatches)).toEqual(new Set(AGGREGATOR_DEFINITIONS.map((a) => a.aggregator)));
		expect(aggMatches).toHaveLength(AGGREGATOR_DEFINITIONS.length);
	});

	it('matches backend policy constants', () => {
		expect(LOW_SAMPLE_THRESHOLD).toBe(extractGoConstNumber('LowSampleThreshold'));
		expect(MAX_COLUMNS).toBe(extractGoConstNumber('MaxMetricColumns'));
		expect(MAX_GATHER_ALL_COLUMNS).toBe(extractGoConstNumber('MaxGatherAllColumns'));
	});

	it('validates LIST_CONTENT_METRICS and LIST_PERSPECTIVES_PAGE against backend/schema.graphql', () => {
		expect(validateAgainstSchema(LIST_CONTENT_METRICS)).toEqual([]);
		expect(validateAgainstSchema(LIST_PERSPECTIVES_PAGE)).toEqual([]);
	});
});
