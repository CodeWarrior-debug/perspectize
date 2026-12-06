/**
 * The Content Type Designer (tools/content-type-designer) marks a column's GraphQL fields
 * "base" when they are all in the Library base. Its LIBRARY_BASE_FIELDS list mirrors
 * LIBRARY_BASE by hand, so this test fails when the two drift apart.
 *
 * The designer's catalog is parsed as text rather than imported: it lives outside frontend/
 * and is compiled by the designer's own tsconfig.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LIBRARY_BASE } from '#lib/utils/libraryColumns/base.js';

const CATALOG = resolve(process.cwd(), '../tools/content-type-designer/src/catalog.ts');

function designerBaseFields(source: string): string[] {
	const block = /export const LIBRARY_BASE_FIELDS[^=]*=\s*\[([^\]]*)\]/.exec(source);
	if (!block) throw new Error('LIBRARY_BASE_FIELDS not found in the designer catalog');
	return [...block[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

describe('designer base fields', () => {
	it("the designer's LIBRARY_BASE_FIELDS equals LIBRARY_BASE's top-level fields", () => {
		const fields = designerBaseFields(readFileSync(CATALOG, 'utf8'));
		expect(fields.length).toBeGreaterThan(0);
		expect([...fields].sort()).toEqual([...LIBRARY_BASE.fields].sort());
	});
});
