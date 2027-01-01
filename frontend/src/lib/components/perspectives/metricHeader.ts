import { getAggregatorDefinition, type MetricAggregator } from '#lib/utils/perspectivesMetrics/registry.js';

/**
 * AG Grid's stock header, so sort and filter behave as everywhere else, with the measure chip under
 * the name. The chip sits outside the label, so clicking it never sorts; the grid's wrapper reads
 * `data-agg-chip` to open the measure menu.
 */
export function metricHeaderTemplate(metric: string, aggregator: MetricAggregator): string {
	const { chip, label } = getAggregatorDefinition(aggregator);
	return `<div class="flex h-full w-full min-w-0 flex-col items-end justify-center gap-0.5">
		<div class="ag-cell-label-container" role="presentation" style="height:auto;width:auto">
			<span data-ref="eMenu" class="ag-header-icon ag-header-cell-menu-button" aria-hidden="true"></span>
			<span data-ref="eFilterButton" class="ag-header-icon ag-header-cell-filter-button" aria-hidden="true"></span>
			<div data-ref="eLabel" class="ag-header-cell-label" role="presentation">
				<span data-ref="eText" class="ag-header-cell-text"></span>
				<span data-ref="eFilter" class="ag-header-icon ag-header-label-icon ag-filter-icon" aria-hidden="true"></span>
				<ag-sort-indicator data-ref="eSortIndicator"></ag-sort-indicator>
			</div>
		</div>
		<button type="button" data-agg-chip="${metric}" aria-label="Change ${metric.toLowerCase()} measure (${label})"
			class="rounded border border-border bg-background/80 px-1.5 py-0.5 text-[10px] font-medium lowercase leading-none text-muted-foreground hover:text-foreground cursor-pointer">${chip} ▾</button>
	</div>`;
}
