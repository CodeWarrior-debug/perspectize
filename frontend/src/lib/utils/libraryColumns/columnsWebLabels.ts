/**
 * The Library's Labels column: the labels a source's own author gave a webpage.
 */
import { EMPTY_VALUE } from '#lib/utils/formatting.js';
import { webPageLabelsOf } from '#lib/utils/webPage.js';
import { textField } from './filterCodec';
import { TIP } from './tooltips';
import type { LibraryColumn } from './definition';

const labelsText = (row: Parameters<typeof webPageLabelsOf>[0] | undefined): string => (row ? webPageLabelsOf(row).join(', ') : '');

// A text filter that matches any one label, on the server too. Not sortable: a page has several.
export const webLabelsColumn: LibraryColumn = {
	colId: 'webLabels',
	label: 'Labels',
	picker: 'data',
	sort: false,
	filter: {
		key: 'weblabel',
		kind: 'text',
		client: (row) => labelsText(row).toLowerCase() || null,
		server: textField('webPageLabel'),
	},
	views: { webpage: 'lg' },
	tooltip: TIP.webLabels,
	exportText: (row) => labelsText(row),
	grid: {
		flex: 1,
		minWidth: 120,
		maxWidth: 260,
		sortable: false,
		filter: 'agTextColumnFilter',
		valueGetter: (params) => labelsText(params.data),
		filterValueGetter: (params) => labelsText(params.data),
		valueFormatter: (params) => params.value || EMPTY_VALUE,
		headerTooltip: "Labels from the source's own author",
	},
};
