import type { ColumnFragment } from './columnFragment.js';

/** The fixed parts of one table's list query; only the column fragments vary. */
export interface TableQueryShape {
	/** e.g. 'ListContent'. Also the memo namespace, so it must be unique per table. */
	operationName: string;
	/** e.g. '($first: Int, $after: String, ...)'. */
	variableDefs: string;
	/** e.g. 'content(first: $first, after: $after, ...)'. */
	rootCall: string;
	/** Selected beside `items`, e.g. 'pageInfo { hasNextPage ... } totalCount'. */
	pageSelection: string;
	/** Always selected; never part of the field-set key. */
	base: ColumnFragment;
}

export interface BuiltTableQuery {
	query: string;
	/** Sorted unique non-base fragment names joined by ','; '' means base only. */
	fieldSetKey: string;
	/** Base fields, then every fragment's fields, unique. */
	fields: readonly string[];
	/** True when the base or any fragment is viewer-scoped. */
	viewerScoped: boolean;
}

const built = new Map<string, BuiltTableQuery>();

/**
 * Composes a table's list query from its base and the chosen column fragments. The
 * result depends only on the set of fragment names, so callers may pass them in any
 * order or with repeats; the same set returns the same (memoised) object and string.
 */
export function buildTableQuery(shape: TableQueryShape, fragments: readonly ColumnFragment[]): BuiltTableQuery {
	const byName = new Map<string, ColumnFragment>();
	for (const fragment of fragments) {
		if (fragment.name !== shape.base.name) byName.set(fragment.name, fragment);
	}
	const names = [...byName.keys()].sort();
	const fieldSetKey = names.join(',');

	const memoKey = `${shape.operationName}|${fieldSetKey}`;
	const cached = built.get(memoKey);
	if (cached) return cached;

	const chosen = names.map((name) => byName.get(name)!);
	const spreads = [shape.base, ...chosen].map((f) => `...${f.name}`).join(' ');
	const query = [
		`query ${shape.operationName}${shape.variableDefs} { ${shape.rootCall} { items { ${spreads} } ${shape.pageSelection} } }`,
		shape.base.text,
		...chosen.map((f) => f.text),
	].join('\n');

	const result: BuiltTableQuery = {
		query,
		fieldSetKey,
		fields: [...new Set([shape.base, ...chosen].flatMap((f) => f.fields))],
		viewerScoped: [shape.base, ...chosen].some((f) => f.viewerScoped),
	};
	built.set(memoKey, result);
	return result;
}

/** True when every fragment name in `smaller` is also in `larger` (both are field-set keys). */
export function fieldSetCovers(larger: string, smaller: string): boolean {
	if (smaller === '') return true;
	const have = new Set(larger === '' ? [] : larger.split(','));
	return smaller.split(',').every((name) => have.has(name));
}
