/**
 * The details modal's row: the full row (GET_CONTENT_DETAILS) merged over the Library list row,
 * and the full row selecting every field any Library list row can carry, so opening the modal never
 * loses a field the list row had (blank tiles for a web page's og image, site name, roles...).
 */
import { describe, expect, it } from 'vitest';
import { parse, type FieldNode, type OperationDefinitionNode } from 'graphql';
import { GET_CONTENT_DETAILS, type ContentItem } from '#lib/queries/content/index.js';
import { detailsSource } from '#lib/queries/content/detailsSource.js';
import { libraryFragmentsByName } from '#lib/utils/libraryColumns/index.js';
import { LIBRARY_BASE } from '#lib/utils/libraryColumns/base.js';

const row = (fields: Record<string, unknown>) => fields as unknown as ContentItem;

describe('detailsSource', () => {
	it('is null with neither row', () => {
		expect(detailsSource(undefined, null)).toBeNull();
		expect(detailsSource(null, null)).toBeNull();
	});

	it('is the list row until the full row arrives', () => {
		const list = row({ id: '4', name: 'An article', webPage: { siteName: 'Example' } });
		expect(detailsSource(undefined, list)).toBe(list);
	});

	it('is the fetched row when the list holds no row (a deep link)', () => {
		const fetched = row({ id: '4', name: 'An article', response: { title: 'x' } });
		expect(detailsSource(fetched, null)).toBe(fetched);
	});

	it('merges the full row over the list row: fetched fields win, list-only fields stay', () => {
		const list = row({
			id: '4',
			name: 'Old name',
			webPage: { siteName: 'Example', imageUrl: 'https://example.com/og.png' },
			addedByUsername: 'alice',
		});
		const fetched = row({ id: '4', name: 'New name', response: { title: 'x' } });
		expect(detailsSource(fetched, list)).toEqual({
			id: '4',
			name: 'New name',
			webPage: { siteName: 'Example', imageUrl: 'https://example.com/og.png' },
			addedByUsername: 'alice',
			response: { title: 'x' },
		});
	});
});

describe('GET_CONTENT_DETAILS selects every field a Library list row can select', () => {
	const operation = parse(GET_CONTENT_DETAILS).definitions[0] as OperationDefinitionNode;
	const contentByID = operation.selectionSet.selections[0] as FieldNode;
	const selected = new Set((contentByID.selectionSet?.selections ?? []).map((s) => (s as FieldNode).name.value));

	it('every LIBRARY_BASE field', () => {
		expect(LIBRARY_BASE.fields.filter((f) => !selected.has(f))).toEqual([]);
	});

	it('every Library column fragment field', () => {
		for (const [name, fragment] of libraryFragmentsByName()) {
			expect(
				fragment.fields.filter((f) => !selected.has(f)),
				name,
			).toEqual([]);
		}
	});
});
