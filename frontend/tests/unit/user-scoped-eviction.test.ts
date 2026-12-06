/**
 * Account-change eviction (`evictAllExceptViewerIndependentQueries`), tested on a REAL QueryClient.
 *
 * The default is to evict. Only keys on the viewer-independent allowlist survive an account change.
 *
 * 1. Guard: every key factory `queryKeys` exports is classified below. A new factory added to
 *    keys.ts fails this test until someone decides whether its data depends on the viewer.
 * 2. The classification agrees with the allowlist: 'shared' factories are allowlisted, and
 *    'scoped' and 'container' factories are not.
 * 3. Eviction removes content rows, lists, aggregates and unknown keys, and leaves the allowlist.
 */
import { describe, it, expect } from 'vitest';
import { queryKeys } from '#lib/queries/keys.js';
import { evictAllExceptViewerIndependentQueries, isViewerIndependentKey } from '#lib/queries/account/index.js';
import { makeClient, seed } from '../helpers/queryBudget';

/**
 * 'shared'    identical for every viewer (verified end to end; allowlisted in userScoped.ts).
 * 'scoped'    depends on the viewer, or may. Evicted on an account change.
 * 'container' a prefix over both kinds. Never allowlisted, so it is evicted if reached.
 */
type Scope = 'shared' | 'scoped' | 'container';

const SCOPE: Record<string, Scope> = {
	all: 'container',

	'content.all': 'container',
	'content.lists': 'container',
	'content.details': 'container',
	'content.detail': 'container',
	'content.list': 'scoped',
	'content.banner': 'scoped',
	'content.row': 'scoped',
	'content.websitePages': 'scoped',
	'content.itemPicker': 'scoped',
	'content.aggregates': 'scoped',
	'content.webPagePreviews': 'scoped',
	'content.webPagePreview': 'scoped',
	'content.comparePickers': 'scoped',
	'content.comparePicker': 'scoped',
	'content.claimList': 'scoped',
	'content.discoverLibrary': 'scoped',
	'content.ownedCounts': 'scoped',
	'content.ownedCount': 'scoped',
	'content.onboardingCoaches': 'scoped',
	'content.onboardingCoach': 'scoped',

	'me.all': 'scoped',
	'me.current': 'scoped',

	'bible.all': 'container',
	'bible.passages': 'shared',
	'bible.passageText': 'shared',
	'bible.interlinears': 'shared',
	'bible.passageInterlinear': 'shared',

	'users.all': 'scoped',
	'users.lists': 'scoped',
	'users.list': 'scoped',
	'users.details': 'scoped',
	'users.detail': 'scoped',

	'categories.all': 'container',
	'categories.searches': 'shared',
	'categories.search': 'shared',

	'perspectives.all': 'scoped',
	'perspectives.lists': 'scoped',
	'perspectives.byUserLists': 'scoped',
	'perspectives.listByUser': 'scoped',
	'perspectives.byContentLists': 'scoped',
	'perspectives.listByContent': 'scoped',
	'perspectives.details': 'scoped',
	'perspectives.detail': 'scoped',

	'userTodos.all': 'scoped',
	'userTodos.lists': 'scoped',
	'userTodos.list': 'scoped',
	'userTodos.lookup': 'scoped',
	'userTodos.details': 'scoped',
	'userTodos.detail': 'scoped',
	'userTodos.actions': 'scoped',
	'userTodos.todoListsAll': 'scoped',
	'userTodos.todoLists': 'scoped',

	'imports.all': 'scoped',
	'imports.lists': 'scoped',
	'imports.list': 'scoped',
	'imports.details': 'scoped',
	'imports.detail': 'scoped',
	'imports.itemDetails': 'scoped',

	'messaging.all': 'scoped',
	'messaging.threads.all': 'scoped',
	'messaging.threads.lists': 'scoped',
	'messaging.threads.list': 'scoped',
	'messaging.threads.details': 'scoped',
	'messaging.threads.detail': 'scoped',
	'messaging.messages.all': 'scoped',
	'messaging.messages.lists': 'scoped',
	'messaging.messages.list': 'scoped',
};

type Factory = (...args: unknown[]) => readonly unknown[];

/** Walks queryKeys and returns each factory's path with one sample key (args 'x', 'y'). */
function enumerateKeys(node: Record<string, unknown>, path: string[] = []): [string, readonly unknown[]][] {
	return Object.entries(node).flatMap(([name, value]): [string, readonly unknown[]][] => {
		const here = [...path, name];
		if (typeof value === 'function') return [[here.join('.'), (value as Factory)('x', 'y')]];
		if (Array.isArray(value)) return [[here.join('.'), value]];
		return enumerateKeys(value as Record<string, unknown>, here);
	});
}

const SAMPLES = enumerateKeys(queryKeys);

describe('query key classification', () => {
	it('classifies every key factory exported by queryKeys', () => {
		const paths = SAMPLES.map(([p]) => p);
		expect(paths.filter((p) => !(p in SCOPE))).toEqual([]);
		expect(Object.keys(SCOPE).filter((p) => !paths.includes(p))).toEqual([]);
	});

	it('allowlists every shared factory and no scoped or container one', () => {
		for (const [path, key] of SAMPLES) {
			if (SCOPE[path] === 'shared') expect(isViewerIndependentKey(key), path).toBe(true);
			if (SCOPE[path] !== 'shared') expect(isViewerIndependentKey(key), path).toBe(false);
		}
	});
});

describe('evictAllExceptViewerIndependentQueries on a real QueryClient', () => {
	it('removes viewer-dependent and unknown entries and keeps the allowlisted ones', () => {
		const client = makeClient();

		// Every sample key of a non-shared factory, plus realistic variants.
		const evicted = [
			...SAMPLES.filter(([p]) => SCOPE[p] !== 'shared').map(([, k]) => k),
			queryKeys.me.current('clerk_user_a'),
			queryKeys.perspectives.listByUser(7),
			queryKeys.content.list({ fields: '', sortBy: 'UPDATED_AT', first: 50 }),
			queryKeys.userTodos.list({ fields: 'PlanCol_priority', first: 100, filter: { userId: 7 } }),
			queryKeys.userTodos.lookup({ first: 50, filter: { userId: 7, contentId: 3 } }),
			queryKeys.content.lists(),
			queryKeys.content.row('1'),
			queryKeys.content.banner('1'),
			queryKeys.content.websitePages('2'),
			queryKeys.content.itemPicker('', []),
			queryKeys.content.detail('1'),
			queryKeys.content.aggregates('1', 'viewer_a'),
			queryKeys.content.aggregates('2', null),
			queryKeys.content.claimList(),
			queryKeys.content.comparePicker('term'),
			queryKeys.content.discoverLibrary(),
			queryKeys.content.ownedCount(7, 'dana'),
			queryKeys.content.onboardingCoach(7),
			queryKeys.content.webPagePreview('https://example.com/a'),
			// Not in queryKeys at all: an unclassified key must be evicted too.
			['tmdb', 'search', 'dune'],
			['app', 'unknown-feature', 'x'],
		];

		const kept = [
			queryKeys.bible.passageText(1, 2),
			queryKeys.bible.passageInterlinear(1, 2),
			queryKeys.categories.search('dog'),
		];

		for (const key of [...evicted, ...kept]) seed(client, key, { seeded: true });

		evictAllExceptViewerIndependentQueries(client);

		for (const key of evicted) {
			expect(client.getQueryState(key), JSON.stringify(key)).toBeUndefined();
		}
		for (const key of kept) {
			expect(client.getQueryState(key), JSON.stringify(key)).toBeDefined();
		}
	});

	it('is a no-op on an empty cache', () => {
		const client = makeClient();
		expect(() => evictAllExceptViewerIndependentQueries(client)).not.toThrow();
		expect(client.getQueryCache().getAll()).toEqual([]);
	});
});
