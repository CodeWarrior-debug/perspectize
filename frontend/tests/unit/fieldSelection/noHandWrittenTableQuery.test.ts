/**
 * The table list queries (`ListContent` for the Library, `UserTodos` for Plan) are built from the
 * chosen columns at run time; no source file writes them by hand. Every other `content` or
 * `userTodos` read is a small fixed query with its own operation name, listed below with the
 * reason it exists, and each one validates against the backend schema.
 *
 * Scans the source text of `src/**\/*.{ts,svelte}`: a gql template whose operation's root field is
 * `content` or `userTodos` must carry an allowlisted operation name.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { Kind, parse, type OperationDefinitionNode } from 'graphql';
import { describe, expect, it } from 'vitest';
import { validateAgainstSchema } from '../../helpers/schemaValidation';

// validateAgainstSchema reads backend/*.graphql, outside frontend/, so this folder is
// excluded from the Stryker sandbox run (vitest.config.stryker.ts).

/** The fixed `content` / `userTodos` reads, each with why it is not a table query. */
const ALLOWED_OPERATIONS: Readonly<Record<string, string>> = {
	ListComparableContent: 'Compare picker: rows with 2+ readable perspectives and their visible count.',
	ListContentPicker: "Plan's Add Todo item picker: just enough to show and choose a row.",
	ListMyClaims: "Declare page: the viewer's claims with their claim payload.",
	ListWebsitePages: "A website's details view: the pages filed under it.",
	DiscoverLibrary: 'Discover cards: URL → library row for the "In Library" state.',
	OwnedContentIds: 'Onboarding: how many rows the viewer added.',
	OnboardingCoachContent: "Onboarding coach: the viewer's recent rows for the perspective step.",
};

/**
 * The Plan table query is still hand-written until the Plan list is built from its columns. That
 * change deletes this entry and turns the `query UserTodos` check on.
 */
const PENDING_TABLE_OPERATIONS: readonly string[] = ['UserTodos'];

const ROOT_FIELDS = new Set(['content', 'userTodos']);

const SRC = resolve(process.cwd(), 'src');

const SOURCE_FILES: { path: string; text: string }[] = (readdirSync(SRC, { recursive: true }) as string[])
	.filter((file) => /\.(ts|svelte)$/.test(file))
	.map((file) => ({ path: relative(process.cwd(), join(SRC, file)), text: readFileSync(join(SRC, file), 'utf8') }));

/** `const NAME = gql`...`` and `const NAME = `...`` bodies in one file, for resolving `${NAME}`. */
function templateConstants(text: string): Map<string, string> {
	const constants = new Map<string, string>();
	for (const match of text.matchAll(/const\s+(\w+)\s*=\s*(?:gql)?`([^`]*)`/g)) constants.set(match[1], match[2]);
	return constants;
}

/** Inlines `${NAME}` interpolations from same-file constants; throws on one it cannot resolve. */
function resolveInterpolations(body: string, constants: Map<string, string>, path: string, depth = 0): string {
	if (depth > 5) throw new Error(`${path}: interpolation nests too deep`);
	return body.replace(/\$\{\s*(\w+)\s*\}/g, (_, name: string) => {
		const value = constants.get(name);
		if (value === undefined) throw new Error(`${path}: cannot resolve \${${name}} in a gql document`);
		return resolveInterpolations(value, constants, path, depth + 1);
	});
}

interface ContentListDocument {
	path: string;
	operationName: string;
	document: string;
}

/** Every gql document in src whose operation reads `content` or `userTodos` at its root. */
function contentListDocuments(): ContentListDocument[] {
	const found: ContentListDocument[] = [];
	for (const { path, text } of SOURCE_FILES) {
		const constants = templateConstants(text);
		// Any mention of the field name: the root-field check below decides, so a read with no
		// arguments (`content { items { id } }`) is caught too.
		for (const match of text.matchAll(/gql`([^`]*)`/g)) {
			if (!/\b(content|userTodos)\b/.test(match[1])) continue;
			const document = resolveInterpolations(match[1], constants, path);
			const operations = parse(document).definitions.filter(
				(d): d is OperationDefinitionNode => d.kind === Kind.OPERATION_DEFINITION,
			);
			for (const operation of operations) {
				const reads = operation.selectionSet.selections.some(
					(s) => s.kind === Kind.FIELD && ROOT_FIELDS.has(s.name.value),
				);
				if (reads) found.push({ path, operationName: operation.name?.value ?? '(anonymous)', document });
			}
		}
	}
	return found;
}

const DOCUMENTS = contentListDocuments();
const CHECKED = DOCUMENTS.filter((d) => !PENDING_TABLE_OPERATIONS.includes(d.operationName));

describe('no hand-written table query', () => {
	it('finds the content-list documents it checks (the scan works)', () => {
		expect(CHECKED.length).toBeGreaterThanOrEqual(Object.keys(ALLOWED_OPERATIONS).length);
	});

	it('no source writes `query ListContent` (the Library builds it from its columns)', () => {
		const offenders = SOURCE_FILES.filter(({ text }) => /\bquery\s+ListContent\b/.test(text)).map((f) => f.path);
		expect(offenders).toEqual([]);
	});

	it.todo('no source writes `query UserTodos` (on once the Plan list is built from its columns)');

	it('every content / userTodos document has an allowlisted operation name', () => {
		const unlisted = CHECKED.filter((d) => !(d.operationName in ALLOWED_OPERATIONS)).map(
			(d) => `${d.path}: ${d.operationName}`,
		);
		expect(unlisted).toEqual([]);
	});

	it('every allowlisted operation still exists in src (no stale entries)', () => {
		const names = new Set(CHECKED.map((d) => d.operationName));
		expect(Object.keys(ALLOWED_OPERATIONS).filter((name) => !names.has(name))).toEqual([]);
	});

	it.each(CHECKED.map((d) => [d.operationName, d] as const))('%s validates against the schema', (_, d) => {
		expect(validateAgainstSchema(d.document)).toEqual([]);
	});
});
