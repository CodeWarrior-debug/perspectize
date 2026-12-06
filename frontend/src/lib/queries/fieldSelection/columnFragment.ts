import { Kind, parse, visit, type FragmentDefinitionNode } from 'graphql';

/**
 * One GraphQL fragment a table column (or the table's base) needs. A table query is
 * composed from a base fragment plus the fragments of the columns on screen.
 */
export interface ColumnFragment {
	/** Fragment name, e.g. 'LibCol_views'. */
	readonly name: string;
	/** Type condition, e.g. 'Content' or 'UserTodo'. */
	readonly onType: string;
	/** The fragment's GraphQL source. */
	readonly text: string;
	/** Top-level field names it selects, in source order. */
	readonly fields: readonly string[];
	/** True when a selected field resolves per viewer, so the result must not be shared. */
	readonly viewerScoped: boolean;
}

/**
 * Parses a single self-contained fragment. Throws when the source holds anything but
 * exactly one fragment, or when the fragment spreads another: a spread would hide fields
 * from `fields` and make the composed query depend on fragments it doesn't include.
 */
export function columnFragment(source: string, opts: { viewerScoped?: boolean } = {}): ColumnFragment {
	const doc = parse(source);
	const fragments = doc.definitions.filter(
		(def): def is FragmentDefinitionNode => def.kind === Kind.FRAGMENT_DEFINITION,
	);
	if (fragments.length !== 1 || doc.definitions.length !== 1) {
		throw new Error(
			`columnFragment expects exactly one fragment definition, got ${fragments.length} fragment(s) in ${doc.definitions.length} definition(s)`,
		);
	}
	const [fragment] = fragments;
	const name = fragment.name.value;

	visit(fragment, {
		FragmentSpread(node) {
			throw new Error(`columnFragment ${name} must not spread another fragment (...${node.name.value})`);
		},
	});

	const fields: string[] = [];
	for (const selection of fragment.selectionSet.selections) {
		if (selection.kind !== Kind.FIELD) {
			throw new Error(`columnFragment ${name} must select fields only at its top level`);
		}
		const field = selection.name.value;
		if (!fields.includes(field)) fields.push(field);
	}

	return {
		name,
		onType: fragment.typeCondition.name.value,
		text: source.trim(),
		fields,
		viewerScoped: opts.viewerScoped ?? false,
	};
}
