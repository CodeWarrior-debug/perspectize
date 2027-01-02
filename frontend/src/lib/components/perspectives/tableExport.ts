import { buildExportTable, type ExportColumn, type ExportMode, type ExportTable } from '#lib/utils/exportTable.js';
import {
	getAggregatorDefinition,
	isNonFeelingMetric,
	type MetricAggregator,
	type PerspectiveMetric,
} from '#lib/utils/perspectivesMetrics/registry.js';
import type { ExportGridApi } from '#lib/utils/exportGrid.js';

interface Row {
	content?: { url: string | null } | null;
}

/**
 * The grid's shown columns and rows as the Library's export table. A column's text is its formatted
 * value. `aggs` names each rollup measure in its header; leave a metric out for a plain header.
 */
export function exportPerspectives(
	api: ExportGridApi,
	mode: ExportMode,
	aggs: Partial<Record<PerspectiveMetric, MetricAggregator>>,
	/** Columns the grid leaves out that the file still needs, ahead of the shown ones. */
	leading: ExportColumn[] = [],
): ExportTable {
	const columns: ExportColumn[] = [...leading];
	for (const col of api.getAllDisplayedColumns()) {
		const colId = col.getColId();
		const name = col.getColDef().headerName;
		if (!name) continue;
		const agg = isNonFeelingMetric(colId) ? aggs[colId] : undefined;
		columns.push({ colId, header: agg ? `${name} (${getAggregatorDefinition(agg).chip})` : name });
	}

	const nodes = new Map<object, unknown>();
	api.forEachNodeAfterFilterAndSort((node) => {
		if (node.data) nodes.set(node.data, node);
	});
	const rows = [...nodes.keys()].map((data) => ({ data, url: (data as Row).content?.url ?? null }));

	return buildExportTable({
		columns,
		rows: rows as never,
		mode,
		cellText: (row, colId) => {
			const rowNode = nodes.get((row as unknown as { data: object }).data);
			return String(api.getCellValue({ rowNode, colKey: colId, useFormatter: true }) ?? '');
		},
	});
}
