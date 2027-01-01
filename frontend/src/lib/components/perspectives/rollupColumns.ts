import type { ColDef, ICellRendererParams } from '@ag-grid-community/core';
import { buildTypeColumn } from './typeColumn.js';
import type { ContentMetricsRow } from '#lib/queries/metrics/index.js';
import { EMPTY_VALUE } from '#lib/utils/emptyValue.js';
import { perspectiveCellRenderer } from '#lib/utils/formatting.js';
import { headerMinWidth } from '#lib/utils/grid-header-width.js';
import { itemColumn, perspectizeColumn } from '#lib/utils/libraryColumns/columnsGeneral.js';
import { libraryItemCellRenderer } from '#lib/utils/libraryItemCellRenderer.js';

export interface RollupColumnHandlers {
	onOpenDetails: (contentId: string) => void;
	onDrillDown: (row: ContentMetricsRow) => void;
}

const COUNT_LABEL = 'Perspectives';

function countCellRenderer(onDrillDown: RollupColumnHandlers['onDrillDown']) {
	return ({ data }: ICellRendererParams<ContentMetricsRow>): HTMLElement => {
		const container = document.createElement('div');
		container.className = 'flex items-center justify-end h-full w-full';
		if (!data) return container;
		if (data.contributors === 0 && !data.minePerspectiveID) {
			container.textContent = EMPTY_VALUE;
			container.classList.add('text-muted-foreground');
			return container;
		}
		const button = document.createElement('button');
		button.type = 'button';
		button.textContent = data.contributors > 0 ? `${data.contributors} ›` : 'Yours ›';
		button.className = 'tabular-nums text-[13px] text-muted-foreground hover:text-primary cursor-pointer';
		button.addEventListener('click', (e) => {
			e.stopPropagation();
			onDrillDown(data);
		});
		container.appendChild(button);
		return container;
	};
}

/**
 * The columns left of the metrics: the Library's add/edit icon and Item cell, fed from the row's
 * content, and the count that drills down to the perspectives. The icon's click is handled by the
 * grid's cell-click event, as in the Library.
 */
export function buildRollupFixedColumns({
	onOpenDetails,
	onDrillDown,
}: RollupColumnHandlers): ColDef<ContentMetricsRow>[] {
	return [
		{
			...(perspectizeColumn.grid as ColDef<ContentMetricsRow>),
			colId: 'perspectize',
			headerName: '',
			headerTooltip: perspectizeColumn.grid.headerTooltip,
			cellRenderer: ({ data }: ICellRendererParams<ContentMetricsRow>) =>
				data
					? perspectiveCellRenderer({
							data: { id: data.content.id },
							context: {
								perspectivesByContentId: new Map(data.minePerspectiveID ? [[data.content.id, true]] : []),
							},
						})
					: '',
		},
		{
			...(itemColumn.grid as ColDef<ContentMetricsRow>),
			colId: 'item',
			headerName: itemColumn.label,
			minWidth: 220,
			filter: false,
			filterValueGetter: undefined,
			sortable: true,
			sortingOrder: ['asc', 'desc'],
			comparator: () => 0,
			valueGetter: ({ data }) => data?.content.displayTitle || data?.content.name,
			cellRenderer: ({ data }: ICellRendererParams<ContentMetricsRow>) =>
				libraryItemCellRenderer({ data: data?.content, context: { onOpenDetails } }),
		},
		buildTypeColumn<ContentMetricsRow>((row) => row.content.contentType),
		{
			colId: 'contributors',
			headerName: COUNT_LABEL,
			type: 'rightAligned',
			minWidth: headerMinWidth(COUNT_LABEL, { filter: false, sortable: false }),
			width: headerMinWidth(COUNT_LABEL, { filter: false, sortable: false }),
			sortable: false,
			valueGetter: ({ data }) => data?.contributors,
			cellRenderer: countCellRenderer(onDrillDown),
		},
	];
}
