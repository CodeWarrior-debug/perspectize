import { describe, expect, it } from 'vitest';
import {
	buildTableQuery,
	columnFragment,
	type TableQueryShape,
} from '#lib/queries/fieldSelection/index.js';
import { fieldSetCovers } from '#lib/queries/fieldSelection/buildTableQuery.js';
import { validateAgainstSchema } from '../../helpers/schemaValidation';

// validateAgainstSchema reads backend/*.graphql, outside frontend/, so this folder is
// excluded from the Stryker sandbox run (vitest.config.stryker.ts).

const base = columnFragment(`fragment Base on Content { id name }`);
const A = columnFragment(`fragment A on Content { viewCount }`);
const B = columnFragment(`fragment B on Content { tags }`);

const shape: TableQueryShape = {
	operationName: 'TestListContent',
	variableDefs: '($first: Int, $after: String)',
	rootCall: 'content(first: $first, after: $after)',
	pageSelection: 'pageInfo { hasNextPage endCursor } totalCount',
	base,
};

describe('columnFragment', () => {
	it('reads the name, the type condition and the top-level fields in source order', () => {
		const frag = columnFragment(`fragment LibCol_category on Content { viewCount primaryCategory { id label } tags }`);
		expect(frag.name).toBe('LibCol_category');
		expect(frag.onType).toBe('Content');
		expect(frag.fields).toEqual(['viewCount', 'primaryCategory', 'tags']);
		expect(frag.viewerScoped).toBe(false);
		expect(frag.text).toContain('fragment LibCol_category on Content');
	});

	it('marks a fragment viewer-scoped only when asked', () => {
		expect(columnFragment(`fragment V on Content { id }`, { viewerScoped: true }).viewerScoped).toBe(true);
	});

	it('throws when the source holds no fragment', () => {
		expect(() => columnFragment(`query Q { content { totalCount } }`)).toThrow();
	});

	it('throws when the source holds more than one fragment', () => {
		expect(() => columnFragment(`fragment X on Content { id } fragment Y on Content { name }`)).toThrow();
	});

	it('throws when the fragment spreads another fragment', () => {
		expect(() => columnFragment(`fragment X on Content { id ...Y }`)).toThrow();
		expect(() => columnFragment(`fragment X on Content { primaryCategory { ...Z } }`)).toThrow();
	});
});

describe('buildTableQuery', () => {
	it('is deterministic: order and duplicates of the fragments do not change the query', () => {
		const one = buildTableQuery(shape, [B, A]);
		const two = buildTableQuery(shape, [A, B, A]);
		expect(one.query).toBe(two.query);
		expect(one.fieldSetKey).toBe('A,B');
		expect(two.fieldSetKey).toBe('A,B');
	});

	it('never puts the base in the key', () => {
		expect(buildTableQuery(shape, []).fieldSetKey).toBe('');
		expect(buildTableQuery(shape, [base, A]).fieldSetKey).toBe('A');
	});

	it('returns the same result object for the same key, and a new one for another key', () => {
		const first = buildTableQuery(shape, [A, B]);
		expect(buildTableQuery(shape, [B, A, B])).toBe(first);
		expect(buildTableQuery(shape, [A])).not.toBe(first);
	});

	it('lays the query out as the operation, then the base, then fragments by name', () => {
		const { query } = buildTableQuery(shape, [B, A]);
		expect(query.startsWith('query TestListContent($first: Int, $after: String) {')).toBe(true);
		expect(query).toContain('items { ...Base ...A ...B }');
		expect(query).toContain('pageInfo { hasNextPage endCursor } totalCount');
		const iBase = query.indexOf('fragment Base');
		const iA = query.indexOf('fragment A ');
		const iB = query.indexOf('fragment B ');
		expect(iBase).toBeGreaterThan(0);
		expect(iA).toBeGreaterThan(iBase);
		expect(iB).toBeGreaterThan(iA);
	});

	it('lists the base fields and every fragment field, unique', () => {
		expect(buildTableQuery(shape, [A]).fields).toEqual(['id', 'name', 'viewCount']);
		const dup = columnFragment(`fragment Dup on Content { name viewCount }`);
		expect(buildTableQuery(shape, [A, dup]).fields).toEqual(['id', 'name', 'viewCount']);
	});

	it('is viewer-scoped only when a fragment (or the base) is', () => {
		expect(buildTableQuery(shape, [A, B]).viewerScoped).toBe(false);
		const mine = columnFragment(`fragment Mine on Content { id }`, { viewerScoped: true });
		expect(buildTableQuery(shape, [A, mine]).viewerScoped).toBe(true);
		const scopedBase = columnFragment(`fragment ScopedBase on Content { id }`, {
			viewerScoped: true,
		});
		expect(buildTableQuery({ ...shape, operationName: 'ScopedList', base: scopedBase }, []).viewerScoped).toBe(true);
	});
});

describe('fieldSetCovers', () => {
	it('is true when every name of the smaller set is in the larger', () => {
		expect(fieldSetCovers('A,B,C', 'A,C')).toBe(true);
		expect(fieldSetCovers('A', '')).toBe(true);
		expect(fieldSetCovers('', '')).toBe(true);
	});

	it('is false when the smaller set names one the larger lacks', () => {
		expect(fieldSetCovers('A', 'A,B')).toBe(false);
		expect(fieldSetCovers('', 'A')).toBe(false);
	});
});

describe('validateAgainstSchema', () => {
	it('accepts a built query that selects real fields', () => {
		expect(validateAgainstSchema(buildTableQuery(shape, [A, B]).query)).toEqual([]);
	});

	it('reports one error naming a field the schema lacks', () => {
		const bad = columnFragment(`fragment Bad on Content { notARealField }`);
		const errors = validateAgainstSchema(buildTableQuery({ ...shape, operationName: 'BadList' }, [bad]).query);
		expect(errors).toHaveLength(1);
		expect(errors[0]).toContain('notARealField');
	});
});
