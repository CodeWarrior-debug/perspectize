import type { ColDef } from '@ag-grid-community/core';
import type { PerspectivesPageRow } from '#lib/queries/metrics/index.js';
import { formatDateCompact, formatDateTime } from '#lib/utils/formatting.js';
import { headerMinWidth } from '#lib/utils/grid-header-width.js';
import {
	DEFAULT_METRIC_COLUMNS,
	getMetricDefinition,
	type PerspectiveMetric,
} from '#lib/utils/perspectivesMetrics/registry.js';
import {
	createFeelingsCellRenderer,
	createOwnerCellRenderer,
	createPerspectiveContentRenderer,
	createRawMetricCellRenderer,
	createReviewCellRenderer,
} from './perspectiveRowRenderers.js';
import { buildTypeColumn } from './typeColumn.js';

export function buildBreakoutColumns({
	optionals,
	onOpenDetails,
	viewerUserId,
}: {
	optionals: readonly PerspectiveMetric[];
	onOpenDetails: (contentId: string) => void;
	viewerUserId: () => number | null;
}): ColDef<PerspectivesPageRow>[] {
	const metricCol = (metric: PerspectiveMetric, extraIndex?: number): ColDef<PerspectivesPageRow> => {
		const label = getMetricDefinition(metric)?.label ?? metric;
		return {
			colId: metric,
			headerName: label,
			sortable: true,
			sortingOrder: ['desc', 'asc'],
			type: 'rightAligned',
			minWidth: headerMinWidth(label, { filter: false, sortable: true }),
			flex: 0.7,
			cellRenderer: createRawMetricCellRenderer(metric, extraIndex),
		};
	};

	return [
		{
			colId: 'content',
			headerName: 'Content',
			sortable: false,
			cellStyle: { padding: 0 },
			minWidth: 190,
			flex: 2,
			cellRenderer: createPerspectiveContentRenderer(onOpenDetails),
		},
		buildTypeColumn<PerspectivesPageRow>((row) => row.content?.contentType),
		{
			colId: 'owner',
			headerName: 'Owner',
			sortable: false,
			minWidth: 120,
			flex: 0.9,
			cellRenderer: createOwnerCellRenderer(viewerUserId),
		},
		{
			colId: 'review',
			headerName: 'Perspective',
			sortable: false,
			minWidth: 150,
			flex: 2.3,
			cellRenderer: createReviewCellRenderer(),
		},
		...DEFAULT_METRIC_COLUMNS.map((m) => metricCol(m)),
		...optionals.map((m, idx) => metricCol(m, idx)),
		{
			colId: 'feelings',
			headerName: 'Feelings',
			sortable: false,
			minWidth: 96,
			flex: 0.8,
			cellRenderer: createFeelingsCellRenderer(),
		},
		{
			colId: 'UPDATED_AT',
			headerName: 'Updated',
			sortable: true,
			sortingOrder: ['desc', 'asc'],
			minWidth: headerMinWidth('Updated', { filter: false, sortable: true }),
			flex: 0.8,
			valueGetter: (p) => (p.data ? formatDateCompact(p.data.updatedAt) : ''),
			tooltipValueGetter: (p) => (p.data ? formatDateTime(p.data.updatedAt) : ''),
		},
	];
}
