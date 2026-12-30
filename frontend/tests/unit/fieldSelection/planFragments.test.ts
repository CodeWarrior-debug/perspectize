/**
 * Each Plan column declares the GraphQL fields it reads (`PlanColumnMeta.data`) on top of the Plan
 * base (`PLAN_BASE`). These tests prove the declarations against the code: every fragment validates
 * against the backend schema, and every column (and the phone card list) reads only the fields its
 * fragment and the base select (a read outside them throws), and reads every field its fragment
 * declares (a declared field no fixture row reads fails).
 *
 * The proxy works at the top level of a UserTodo: `content`, `action` and `list` are one field each.
 */
import { describe, expect, it } from 'vitest';
import { buildTableQuery, type ColumnFragment, type TableQueryShape } from '#lib/queries/fieldSelection/index.js';
import type { UserTodoItem } from '#lib/queries/userTodos/index.js';
import { PLAN_BASE, PLAN_LIST_SHAPE, planListQuery } from '#lib/queries/userTodos/planListQuery.js';
import {
	PLAN_COLUMNS,
	buildPlanColumnDefs,
	planContentLabel,
	planListLabel,
	planPercentLabel,
	planStatusLabel,
	planTypeLabel,
	type PlanColumnMeta,
} from '#lib/utils/plan-grid-config.js';
import { addPerspectiveDisabledReason } from '#lib/utils/plan-todo-helpers.js';
import { schemaTypeFieldNames, validateAgainstSchema } from '../../helpers/schemaValidation';

// validateAgainstSchema reads backend/*.graphql, outside frontend/, so this folder is
// excluded from the Stryker sandbox run (vitest.config.stryker.ts).

/** Every UserTodo field a row could select: the proxy's universe. */
const UNIVERSE: ReadonlySet<string> = new Set(schemaTypeFieldNames('UserTodo'));

/** Fields no column or card reads, so the list query leaves them out. */
const UNREAD_FIELDS = ['user', 'createdAt', 'updatedAt'];

function testQuery(operationName: string, fragments: readonly ColumnFragment[]): string {
	const shape: TableQueryShape = { ...PLAN_LIST_SHAPE, operationName };
	return buildTableQuery(shape, fragments).query;
}

const withData = PLAN_COLUMNS.filter((c): c is PlanColumnMeta & { data: ColumnFragment } => !!c.data);

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const ACTION = { id: '2', key: 'consume', label: 'Consume', description: '', typicalSequence: 2, isPreset: true };

const COMMON: UserTodoItem = {
	id: '1',
	user: { id: '7', username: 'ada' },
	content: null,
	name: null,
	action: ACTION,
	priority: 7500,
	status: 'IN_PROGRESS',
	percentComplete: 40,
	startDate: '2026-10-01',
	endDate: '2026-10-20',
	dueDate: '2026-11-01',
	comments: '<p>Some <b>notes</b></p>',
	privacy: 'PRIVATE',
	list: { id: '3', name: 'Reading' },
	listPosition: 2,
	createdAt: '2026-10-01T12:00:00Z',
	updatedAt: '2026-10-02T12:00:00Z',
};

const FIXTURES: Record<string, UserTodoItem> = {
	freeText: { ...COMMON, id: '1', name: 'Read the paper', list: null, listPosition: null },
	youtube: {
		...COMMON,
		id: '2',
		content: {
			id: '10',
			name: 'A video',
			url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
			contentType: 'YOUTUBE_VIDEO',
			displayTitle: null,
			verseStartID: null,
			verseEndID: null,
			movie: null,
			book: null,
		},
	},
	movie: {
		...COMMON,
		id: '3',
		content: {
			id: '11',
			name: 'Inception',
			url: 'https://www.themoviedb.org/movie/27205',
			contentType: 'MOVIE',
			displayTitle: null,
			verseStartID: null,
			verseEndID: null,
			movie: { tmdbId: 27205, posterPath: '/poster.jpg', year: 2010 },
			book: null,
		},
	},
	book: {
		...COMMON,
		id: '4',
		content: {
			id: '12',
			name: 'Dune',
			url: 'https://openlibrary.org/works/OL893415W',
			contentType: 'BOOK',
			displayTitle: null,
			verseStartID: null,
			verseEndID: null,
			movie: null,
			book: { workKey: '/works/OL893415W', title: 'Dune', coverId: 11481354 },
		},
	},
	passage: {
		...COMMON,
		id: '5',
		content: {
			id: '13',
			name: 'John 3:16',
			url: 'https://www.biblegateway.com/passage/?search=John+3%3A16',
			contentType: 'BIBLE_PASSAGE',
			displayTitle: 'For God so loved',
			verseStartID: 26003016,
			verseEndID: 26003016,
			movie: null,
			book: null,
		},
	},
};

// ---------------------------------------------------------------------------
// Recording proxy and the column harness
// ---------------------------------------------------------------------------

function recordingRow(fixture: UserTodoItem, allowed: ReadonlySet<string>, reads: Set<string>): UserTodoItem {
	return new Proxy(fixture, {
		get(target, key, receiver) {
			if (typeof key === 'string' && UNIVERSE.has(key)) {
				if (!allowed.has(key)) throw new Error(`read unselected field "${key}"`);
				reads.add(key);
			}
			return Reflect.get(target, key, receiver);
		},
	});
}

type AnyFn = (...args: unknown[]) => unknown;
const fn = (f: unknown): AnyFn | null => (typeof f === 'function' ? (f as AnyFn) : null);

const DEFS = buildPlanColumnDefs(false);

/** Runs everything a column can read from a row, the way AG Grid calls it. */
function exerciseColumn(colId: string, row: UserTodoItem): void {
	const def = DEFS.find((d) => d.colId === colId);
	if (!def) throw new Error(`no column def for ${colId}`);
	const node = { data: row };
	const base = { data: row, node, colDef: def };
	const value = fn(def.valueGetter)?.(base);
	const valueFormatted = fn(def.valueFormatter)?.({ ...base, value }) ?? null;
	fn(def.cellRenderer)?.({ ...base, value, valueFormatted });
	fn(def.tooltipValueGetter)?.({ ...base, value });
}

/** Everything the phone card list (PlanTable's card mode) reads from a row. */
function exerciseCard(row: UserTodoItem): void {
	planContentLabel(row);
	planTypeLabel(row);
	void row.action.label;
	planStatusLabel(row.status);
	planPercentLabel(row.percentComplete);
	planListLabel(row.list, row.listPosition);
	addPerspectiveDisabledReason(row);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('schema', () => {
	it('validates the base alone', () => {
		expect(validateAgainstSchema(testQuery('PlanFragTest_base', []))).toEqual([]);
	});

	it('validates every column fragment', () => {
		for (const col of withData) {
			expect(validateAgainstSchema(testQuery(`PlanFragTest_${col.colId}`, [col.data])), col.colId).toEqual([]);
		}
	});

	it('validates the query of every fragment at once', () => {
		expect(
			validateAgainstSchema(
				testQuery(
					'PlanFragTest_all',
					withData.map((c) => c.data),
				),
			),
		).toEqual([]);
	});

	it('validates the real built queries: every column, and the base only', () => {
		expect(validateAgainstSchema(planListQuery(null).query)).toEqual([]);
		const baseOnly = Object.fromEntries(PLAN_COLUMNS.map((c) => [c.colId, false]));
		const built = planListQuery(baseOnly);
		expect(built.fieldSetKey).toBe('');
		expect(validateAgainstSchema(built.query)).toEqual([]);
	});

	it('the base and the fragments together select every UserTodo field but user, createdAt and updatedAt', () => {
		const union = new Set([...PLAN_BASE.fields, ...withData.flatMap((c) => c.data.fields)]);
		expect([...union].sort()).toEqual([...UNIVERSE].filter((f) => !UNREAD_FIELDS.includes(f)).sort());
	});
});

describe('fragment names and fields', () => {
	it('names the base PlanBase on UserTodo, holding what the pinned columns, drag and the card list read', () => {
		expect(PLAN_BASE.name).toBe('PlanBase');
		expect(PLAN_BASE.onType).toBe('UserTodo');
		expect([...PLAN_BASE.fields].sort()).toEqual(
			['id', 'name', 'listPosition', 'status', 'percentComplete', 'list', 'content', 'action'].sort(),
		);
	});

	it('gives exactly priority, the dates, privacy and comments a fragment, named PlanCol_<colId>', () => {
		expect(withData.map((c) => c.colId)).toEqual([
			'priority',
			'startDate',
			'endDate',
			'dueDate',
			'privacy',
			'comments',
		]);
		for (const col of withData) {
			expect(col.data.name, col.colId).toBe(`PlanCol_${col.colId}`);
			expect(col.data.onType, col.colId).toBe('UserTodo');
			expect(col.data.fields, col.colId).toEqual([col.colId]);
		}
	});

	it('pinned columns have no fragment of their own', () => {
		for (const col of PLAN_COLUMNS.filter((c) => c.picker === 'none')) expect(col.data, col.colId).toBeUndefined();
	});
});

describe('coverage: each column reads exactly its base and fragment fields', () => {
	for (const col of PLAN_COLUMNS) {
		it(col.colId, () => {
			const allowed = new Set([...PLAN_BASE.fields, ...(col.data?.fields ?? [])]);
			const read = new Set<string>();
			for (const [name, fixture] of Object.entries(FIXTURES)) {
				const reads = new Set<string>();
				expect(() => exerciseColumn(col.colId, recordingRow(fixture, allowed, reads)), name).not.toThrow();
				for (const f of reads) read.add(f);
			}
			const unread = (col.data?.fields ?? []).filter((f) => !read.has(f));
			expect(unread, 'declared but never read').toEqual([]);
		});
	}
});

describe('base-only rows', () => {
	const allowed = new Set(PLAN_BASE.fields);

	it('the card list reads only base fields', () => {
		for (const [name, fixture] of Object.entries(FIXTURES)) {
			expect(() => exerciseCard(recordingRow(fixture, allowed, new Set())), name).not.toThrow();
		}
	});

	it("every column's valueGetter runs on a row holding only base fields", () => {
		const baseOnly = (fixture: UserTodoItem) =>
			Object.fromEntries(
				Object.entries(fixture).filter(([k]) => PLAN_BASE.fields.includes(k)),
			) as unknown as UserTodoItem;
		for (const [name, fixture] of Object.entries(FIXTURES)) {
			const data = baseOnly(fixture);
			for (const def of DEFS) {
				const getter = fn(def.valueGetter);
				if (!getter) continue;
				expect(() => getter({ data, node: { data }, colDef: def }), `${def.colId} ${name}`).not.toThrow();
			}
		}
	});
});
