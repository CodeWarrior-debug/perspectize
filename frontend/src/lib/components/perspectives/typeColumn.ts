import type { ColDef, GridApi, ValueGetterParams, ICellRendererParams } from '@ag-grid-community/core';
import { ContentTypeFilter, type ContentTypeFilterModel } from '#lib/utils/contentTypeFilter.js';
import { typeCellRenderer } from '#lib/utils/formatting.js';
import { capitalizeContentType } from '#lib/utils/grid-config.js';
import { headerMinWidth } from '#lib/utils/grid-header-width.js';
import { typeColumn } from '#lib/utils/libraryColumns/columnsGeneral.js';

/** The Library's type checkboxes over rows the server has already filtered. */
class ServerTypeFilter extends ContentTypeFilter {
	doesFilterPass(): boolean {
		return true;
	}
}

/** The Library's Type column, for rows that carry the type somewhere other than `contentType`. */
export function buildTypeColumn<Row>(typeOf: (row: Row) => string | undefined): ColDef<Row> {
	return {
		colId: 'type',
		headerName: typeColumn.label,
		headerTooltip: typeColumn.grid.headerTooltip,
		minWidth: headerMinWidth(typeColumn.label, { filter: true, sortable: false }),
		maxWidth: typeColumn.grid.maxWidth,
		flex: typeColumn.grid.flex,
		sortable: false,
		filter: ServerTypeFilter,
		valueGetter: (p: ValueGetterParams<Row>) => capitalizeContentType(p.data ? typeOf(p.data) : undefined),
		cellRenderer: ({ data }: ICellRendererParams<Row>) => {
			const contentType = data ? typeOf(data) : undefined;
			return contentType ? typeCellRenderer({ data: { contentType } }) : '';
		},
	};
}

/** The URL's types for a grid filter model. */
export function typesFromFilterModel(model: Record<string, unknown>): string[] {
	const values = (model.type as ContentTypeFilterModel | undefined)?.values ?? [];
	return values.map((v) => v.toUpperCase());
}

/** The grid filter model for the URL's types. */
export function typeFilterModel(types: readonly string[]): { type: ContentTypeFilterModel } | null {
	return types.length > 0 ? { type: { filterType: 'set', values: types.map((t) => t.toLowerCase()) } } : null;
}

/** Ticks the grid's type checkboxes to match the URL. */
export function showTypeFilter<Row>(api: GridApi<Row>, types: readonly string[]): void {
	if (typesFromFilterModel(api.getFilterModel()).join() !== types.join()) api.setFilterModel(typeFilterModel(types));
}

/** Writes a tick or untick in the grid's type checkboxes to the URL. */
export function syncTypeFilter<Row>(
	api: GridApi<Row>,
	types: readonly string[],
	onUpdateState: (patch: { types: string[] }) => void,
): void {
	const next = typesFromFilterModel(api.getFilterModel());
	if ([...next].sort().join() !== [...types].sort().join()) onUpdateState({ types: next });
}
