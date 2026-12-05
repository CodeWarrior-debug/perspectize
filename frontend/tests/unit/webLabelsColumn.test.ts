import { describe, it, expect } from 'vitest';
import {
	libraryColumn,
	COL_TO_FILTER_KEY,
	DATA_COLUMNS,
	exportCellText,
	defaultColumnVisibility,
} from '#lib/utils/libraryColumns/index.js';
import { webPageLabelsOf } from '#lib/utils/webPage.js';

const row = (labels?: string[]) => ({ url: 'https://a.test/p', webPage: labels ? { labels } : null }) as never;
const column = libraryColumn('webLabels')!;

describe('Library Labels column', () => {
	it('reads the labels, or none', () => {
		expect(webPageLabelsOf(row(['Family', 'History']))).toEqual(['Family', 'History']);
		expect(webPageLabelsOf(row())).toEqual([]);
	});

	it('is a pickable, unsortable column', () => {
		expect(DATA_COLUMNS).toContainEqual({ colId: 'webLabels', label: 'Labels' });
		expect(column.sort).toBe(false);
	});

	it('shows by default in the webpage view on wide screens only', () => {
		expect(defaultColumnVisibility('lg', 'webpage').visible).toContain('webLabels');
		expect(defaultColumnVisibility('md', 'webpage').visible).not.toContain('webLabels');
		expect(defaultColumnVisibility('lg', 'general').visible).not.toContain('webLabels');
	});

	it('filters on the server and matches any one label on the card list', () => {
		expect(COL_TO_FILTER_KEY.webLabels).toBe('weblabel');
		const filter = column.filter!;
		expect(filter.clientOnly).toBeFalsy();
		expect((filter.server as (v: string) => unknown)('hist')).toEqual({ webPageLabel: 'hist' });
		expect((filter.client as (r: unknown) => string)(row(['Family', 'History']))).toContain('history');
		expect((filter.client as (r: unknown) => string | null)(row())).toBeNull();
	});

	it('exports every label, and nothing when there are none', () => {
		expect(exportCellText(row(['Family', 'History']), 'webLabels', null)).toBe('Family, History');
		expect(exportCellText(row(), 'webLabels', null)).toBe('');
	});
});
