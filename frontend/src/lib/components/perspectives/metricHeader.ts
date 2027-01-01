import { getAggregatorDefinition, type MetricAggregator } from '#lib/utils/perspectivesMetrics/registry.js';

/**
 * AG Grid's stock header, so sort and filter behave as everywhere else, with the measure chip centred
 * under the name. The chip sits outside the label, so clicking it never sorts; the grid's wrapper
 * reads `data-agg-chip` to open the measure menu. The arrow and funnel hang left of the pair,
 * so the name stays centred over its values.
 */
export function metricHeaderTemplate(metric: string, aggregator: MetricAggregator): string {
	const { chip, label } = getAggregatorDefinition(aggregator);
	const tone = aggregator === 'AVG' ? 'text-muted-foreground hover:text-foreground' : 'text-primary';
	return `<div class="chip-header flex w-full min-w-0 items-start justify-center">
		<div class="relative flex min-w-0 flex-col items-center gap-0.5">
			<div class="chip-header-icons absolute right-full top-0 flex items-center">
				<span data-ref="eMenu" class="ag-header-icon ag-header-cell-menu-button" aria-hidden="true"></span>
				<span data-ref="eFilterButton" class="ag-header-icon ag-header-cell-filter-button" aria-hidden="true"></span>
				<span data-ref="eFilter" class="ag-header-icon ag-header-label-icon ag-filter-icon" aria-hidden="true"></span>
				<ag-sort-indicator data-ref="eSortIndicator"></ag-sort-indicator>
			</div>
			<div data-ref="eLabel" class="ag-header-cell-label" role="presentation">
				<span data-ref="eText" class="ag-header-cell-text"></span>
			</div>
		<button type="button" data-agg-chip="${metric}" aria-label="Change ${metric.toLowerCase()} measure (${label})"
				class="rounded border border-border/60 px-1.5 py-0.5 text-[10px] font-medium lowercase leading-none hover:border-border focus-visible:border-border cursor-pointer ${tone}">${chip} ▾</button>
		</div>
	</div>`;
}
