/**
 * Cache-contract tests for the userTodos query domain (frontend/CLAUDE.md →
 * "Query caching & call budget"). Each hook runs for real except that
 * createQuery/createMutation return their options object, so the tests can drive
 * the hook's own queryFn/mutationFn/onSuccess against a REAL QueryClient.
 *
 * The network is mocked at graphqlRequest, so "fetches" counts real hook calls.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { hashKey, type QueryClient, type QueryKey } from '@tanstack/svelte-query';
import { queryKeys } from '#lib/queries/keys.js';
import { invalidationOutcome, makeClient, mountConsumers, seed } from '../helpers/queryBudget';
import {
	TODO_ACTIONS_STALE_TIME_MS,
	USER_TODO_STALE_TIME_MS,
	type UserTodoItem,
	type UserTodosArgs,
} from '#lib/queries/userTodos/index.js';
import { useUserTodos } from '#lib/queries/userTodos/useUserTodos.js';
import { planListQuery } from '#lib/queries/userTodos/planListQuery.js';
import { savePlanLayout } from '#lib/utils/planColumnLayouts.js';
import { PLAN_COLUMNS } from '#lib/utils/plan-grid-config.js';
import { useFetchUserTodos } from '#lib/queries/userTodos/useFetchUserTodos.js';
import { useUserTodoLists } from '#lib/queries/userTodos/useUserTodoLists.js';
import { useTodoActions } from '#lib/queries/userTodos/useTodoActions.js';
import { useCreateUserTodo } from '#lib/queries/userTodos/useCreateUserTodo.js';
import { useUpdateUserTodo } from '#lib/queries/userTodos/useUpdateUserTodo.js';
import { usePrefetchUserTodo, userTodoOptions, useUserTodo } from '#lib/queries/userTodos/useUserTodo.js';
import { createRowHoverPrefetch } from '#lib/utils/rowHoverPrefetch.js';
import { useDeleteUserTodo } from '#lib/queries/userTodos/useDeleteUserTodo.js';
import { useCreateTodoAction } from '#lib/queries/userTodos/useCreateTodoAction.js';
import { useReorderUserTodoList } from '#lib/queries/userTodos/useReorderUserTodoList.js';
import { useCreateUserTodoList } from '#lib/queries/userTodos/useCreateUserTodoList.js';
import { useUpdateUserTodoList } from '#lib/queries/userTodos/useUpdateUserTodoList.js';
import { useDeleteUserTodoList } from '#lib/queries/userTodos/useDeleteUserTodoList.js';

const { graphqlRequest } = vi.hoisted(() => ({ graphqlRequest: vi.fn() }));

let client: QueryClient;

vi.mock('@tanstack/svelte-query', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@tanstack/svelte-query')>();
	return {
		...actual,
		// Return the options object itself so the hook's queryFn/mutationFn can be driven directly.
		createQuery: (optionsFn: () => unknown) => optionsFn(),
		createMutation: (optionsFn: () => unknown) => optionsFn(),
		useQueryClient: () => client,
	};
});
vi.mock('#lib/queries/client.js', () => ({ graphqlRequest }));

/** The subset of TanStack options these tests read. */
interface HookOptions {
	queryKey: QueryKey;
	queryFn: () => Promise<unknown>;
	staleTime?: number;
	enabled?: boolean;
}

interface HookMutation {
	mutationFn: (input: any) => Promise<any>;
	onSuccess: (data: any, variables: any) => void;
}

const asOptions = (hook: unknown) => hook as HookOptions;
const asMutation = (hook: unknown) => hook as HookMutation;

const PAGE: UserTodosArgs = { first: 10, sortBy: 'CREATED_AT', sortOrder: 'DESC' };

// Shared keys used across the eviction tests.
const LIST_A = queryKeys.userTodos.list({ first: 10, fields: '' });
const LIST_B = queryKeys.userTodos.list({ first: 10, filter: { listId: 3 }, sortBy: 'LIST_POSITION', fields: '' });
const LOOKUP_A = queryKeys.userTodos.lookup({ first: 50, filter: { userId: 42, contentId: 3 } });
const ACTIONS = queryKeys.userTodos.actions();
const OWNER_LISTS = queryKeys.userTodos.todoLists(42);
const OTHER_OWNER_LISTS = queryKeys.userTodos.todoLists(7);
const DETAIL_9 = queryKeys.userTodos.detail('9');
const DETAIL_10 = queryKeys.userTodos.detail('10');
const DETAIL_11 = queryKeys.userTodos.detail('11');
const DETAIL_8 = queryKeys.userTodos.detail('8');
const CONTENT_DETAIL = queryKeys.content.detail('3');
const PERSPECTIVES_BY_USER = queryKeys.perspectives.listByUser(42);

beforeEach(() => {
	localStorage.clear();
	client = makeClient();
	graphqlRequest.mockReset();
	graphqlRequest.mockResolvedValue({});
});

describe('queryKeys.userTodos', () => {
	it('list(filters) is the lists prefix plus the exact variables and the field set', () => {
		expect(queryKeys.userTodos.list({ first: 10, fields: '' })).toEqual([
			'app',
			'userTodos',
			'list',
			{ first: 10, fields: '' },
		]);
	});

	it('lookup(args) sits under lists(), so a list invalidation evicts it too', () => {
		const key = queryKeys.userTodos.lookup({ first: 50 });
		expect(key.slice(0, queryKeys.userTodos.lists().length)).toEqual([...queryKeys.userTodos.lists()]);
		expect(key).toEqual(['app', 'userTodos', 'list', 'lookup', { first: 50 }]);
	});

	it('todoLists(userId) sits under todoListsAll() and never under lists()', () => {
		const key = queryKeys.userTodos.todoLists(42);
		expect(key.slice(0, queryKeys.userTodos.todoListsAll().length)).toEqual([...queryKeys.userTodos.todoListsAll()]);
		expect(key.slice(0, queryKeys.userTodos.lists().length)).not.toEqual([...queryKeys.userTodos.lists()]);
	});
});

describe('query hooks: de-duplication, freshness and staleTime', () => {
	it('useUserTodos: three consumers of one page cost one network call', async () => {
		const opts = asOptions(
			useUserTodos(
				() => PAGE,
				() => 0,
			),
		);
		await mountConsumers(client, opts, 3);
		expect(graphqlRequest).toHaveBeenCalledTimes(1);
	});

	it('useUserTodos: a remount inside staleTime costs no call', async () => {
		const opts = asOptions(
			useUserTodos(
				() => PAGE,
				() => 0,
			),
		);
		(await mountConsumers(client, opts, 1))();
		(await mountConsumers(client, opts, 1))();
		expect(graphqlRequest).toHaveBeenCalledTimes(1);
	});

	it('useUserTodos: uses the 2-minute user-todo staleTime', () => {
		expect(
			asOptions(
				useUserTodos(
					() => PAGE,
					() => 0,
				),
			).staleTime,
		).toBe(USER_TODO_STALE_TIME_MS);
		expect(USER_TODO_STALE_TIME_MS).toBe(120_000);
	});

	it('useUserTodoLists: three consumers cost one call and a remount inside staleTime costs none', async () => {
		const opts = asOptions(useUserTodoLists(() => 42));
		await mountConsumers(client, opts, 3);
		(await mountConsumers(client, opts, 1))();
		expect(graphqlRequest).toHaveBeenCalledTimes(1);
		expect(opts.staleTime).toBe(USER_TODO_STALE_TIME_MS);
	});

	it('useUserTodoLists: disabled while there is no user', () => {
		expect(asOptions(useUserTodoLists(() => null)).enabled).toBe(false);
		expect(asOptions(useUserTodoLists(() => 42)).enabled).toBe(true);
	});

	it('useTodoActions: 30-minute staleTime; a remount inside it costs no call', async () => {
		const opts = asOptions(useTodoActions());
		expect(opts.staleTime).toBe(TODO_ACTIONS_STALE_TIME_MS);
		expect(TODO_ACTIONS_STALE_TIME_MS).toBe(30 * 60_000);
		(await mountConsumers(client, opts, 2))();
		(await mountConsumers(client, opts, 1))();
		expect(graphqlRequest).toHaveBeenCalledTimes(1);
	});

	it('useTodoActions: honours the enabled gate', () => {
		expect(asOptions(useTodoActions(() => false)).enabled).toBe(false);
	});
});

describe('query key hygiene: every variable useUserTodos sends changes the key', () => {
	const base: UserTodosArgs = { first: 10, sortBy: 'CREATED_AT', sortOrder: 'DESC', includeTotalCount: false };

	it('the key hash is stable for equal variables', () => {
		const a = asOptions(
			useUserTodos(
				() => ({ ...base }),
				() => 0,
			),
		).queryKey;
		const b = asOptions(
			useUserTodos(
				() => ({ ...base }),
				() => 0,
			),
		).queryKey;
		expect(hashKey(a)).toBe(hashKey(b));
	});

	it.each([
		['first', { first: 20 }],
		['after', { after: 'cursor:9' }],
		['last', { last: 5 }],
		['before', { before: 'cursor:2' }],
		['sortBy', { sortBy: 'PRIORITY' as const }],
		['sortOrder', { sortOrder: 'ASC' as const }],
		['includeTotalCount', { includeTotalCount: true }],
		['filter.userId', { filter: { userId: 42 } }],
		['filter.contentId', { filter: { contentId: 3 } }],
		['filter.listId', { filter: { listId: 3 } }],
		['filter.unlisted', { filter: { unlisted: true } }],
		['filter.status', { filter: { status: ['DONE' as const] } }],
		['filter.actionId', { filter: { actionId: 2 } }],
	])('changing %s changes the key', (_name, change) => {
		const changed = asOptions(
			useUserTodos(
				() => ({ ...base, ...change }),
				() => 0,
			),
		).queryKey;
		const original = asOptions(
			useUserTodos(
				() => ({ ...base }),
				() => 0,
			),
		).queryKey;
		expect(hashKey(changed)).not.toBe(hashKey(original));
	});

	it('the key carries the same variables the queryFn sends', async () => {
		const opts = asOptions(
			useUserTodos(
				() => ({ ...base, filter: { listId: 3 } }),
				() => 0,
			),
		);
		await opts.queryFn();
		expect(graphqlRequest.mock.calls[0][1]).toEqual({ ...base, filter: { listId: 3 } });
		expect(opts.queryKey).toEqual(
			queryKeys.userTodos.list({ ...base, filter: { listId: 3 }, fields: planListQuery(null).fieldSetKey }),
		);
	});

	it('the Unlisted view sends unlisted to the server and keys on it', async () => {
		const unlisted = { ...base, filter: { userId: 42, unlisted: true } };
		const opts = asOptions(
			useUserTodos(
				() => unlisted,
				() => 0,
			),
		);
		await opts.queryFn();
		expect(graphqlRequest.mock.calls[0][1]).toEqual(unlisted);
		expect(opts.queryKey).toEqual(queryKeys.userTodos.list({ ...unlisted, fields: planListQuery(null).fieldSetKey }));
	});

	it('useUserTodoLists: each owner gets its own entry', () => {
		const forOwner42 = asOptions(useUserTodoLists(() => 42)).queryKey;
		const forOwner7 = asOptions(useUserTodoLists(() => 7)).queryKey;
		expect(hashKey(forOwner42)).not.toBe(hashKey(forOwner7));
	});
});

describe('useFetchUserTodos: the perspective-save lookup has its own query and key', () => {
	const LOOKUP: UserTodosArgs = {
		first: 50,
		filter: { userId: 42, contentId: 3, status: ['NOT_STARTED', 'IN_PROGRESS'] },
	};

	it('one lookup costs one call, and a second lookup inside staleTime costs none', async () => {
		graphqlRequest.mockResolvedValue({ userTodos: { items: [], pageInfo: {}, totalCount: null } });
		const lookup = useFetchUserTodos();
		expect(await lookup(LOOKUP)).toEqual([]);
		expect(await lookup(LOOKUP)).toEqual([]);
		expect(graphqlRequest).toHaveBeenCalledTimes(1);
		expect(graphqlRequest.mock.calls[0][1]).toEqual(LOOKUP);
	});

	it('sends the UserTodosLookup query with the full todo shape, whatever the Plan columns', async () => {
		savePlanLayout(Object.fromEntries(PLAN_COLUMNS.map((c) => [c.colId, false])));
		graphqlRequest.mockResolvedValue({ userTodos: { items: [], pageInfo: {}, totalCount: null } });
		await useFetchUserTodos()(LOOKUP);
		const query = graphqlRequest.mock.calls[0][0] as string;
		expect(query).toMatch(/query UserTodosLookup\b/);
		expect(query).toContain('...UserTodoFields');
		for (const field of ['comments', 'priority', 'dueDate', 'privacy', 'createdAt', 'updatedAt']) {
			expect(query, field).toMatch(new RegExp(`\\b${field}\\b`));
		}
	});

	it('fills userTodos.lookup(args), not a Plan list entry', async () => {
		const items = [{ id: '9' }] as unknown as UserTodoItem[];
		graphqlRequest.mockResolvedValue({ userTodos: { items, pageInfo: {}, totalCount: null } });
		await useFetchUserTodos()(LOOKUP);
		expect(client.getQueryData(queryKeys.userTodos.lookup(LOOKUP))).toEqual({
			userTodos: { items, pageInfo: {}, totalCount: null },
		});
		expect(client.getQueryCache().findAll({ queryKey: queryKeys.userTodos.lists() })).toHaveLength(1);
	});

	it('invalidating userTodos.lists() evicts the lookup', async () => {
		graphqlRequest.mockResolvedValue({ userTodos: { items: [], pageInfo: {}, totalCount: null } });
		await useFetchUserTodos()(LOOKUP);
		await client.invalidateQueries({ queryKey: queryKeys.userTodos.lists() });
		expect(client.getQueryState(queryKeys.userTodos.lookup(LOOKUP))?.isInvalidated).toBe(true);
	});
});

describe('useUserTodos: the list is built from the chosen columns', () => {
	const ARGS: UserTodosArgs = { first: 100, sortBy: 'CREATED_AT', sortOrder: 'DESC', filter: { userId: 42 } };
	const offeredOff = () =>
		Object.fromEntries(PLAN_COLUMNS.filter((c) => c.picker === 'data').map((c) => [c.colId, false]));
	const response = (id: string) => ({
		userTodos: {
			items: [{ id }],
			pageInfo: { hasNextPage: false, hasPreviousPage: false, startCursor: null, endCursor: null },
			totalCount: 1,
		},
	});

	it('the key holds fields; the variables sent do not', async () => {
		const opts = asOptions(
			useUserTodos(
				() => ARGS,
				() => 0,
			),
		);
		const built = planListQuery(null);
		expect(opts.queryKey.at(-1)).toEqual({ ...ARGS, fields: built.fieldSetKey });
		await opts.queryFn();
		expect(graphqlRequest.mock.calls[0][0]).toBe(built.query);
		expect(graphqlRequest.mock.calls[0][1]).toEqual(ARGS);
		expect(graphqlRequest.mock.calls[0][1]).not.toHaveProperty('fields');
	});

	it('with no saved layout, selects every column fragment', () => {
		const key = asOptions(
			useUserTodos(
				() => ARGS,
				() => 0,
			),
		).queryKey.at(-1) as { fields: string };
		expect(key.fields.split(',')).toEqual([
			'PlanCol_comments',
			'PlanCol_dueDate',
			'PlanCol_endDate',
			'PlanCol_priority',
			'PlanCol_privacy',
			'PlanCol_startDate',
		]);
	});

	it('reads the saved layout: hidden columns leave the key and the query', async () => {
		savePlanLayout({ ...offeredOff(), priority: true });
		const opts = asOptions(
			useUserTodos(
				() => ARGS,
				() => 1,
			),
		);
		expect(opts.queryKey.at(-1)).toEqual({ ...ARGS, fields: 'PlanCol_priority' });
		await opts.queryFn();
		const query = graphqlRequest.mock.calls[0][0] as string;
		expect(query).toMatch(/^query UserTodos\(/);
		expect(query).toContain('PlanCol_priority');
		expect(query).not.toContain('PlanCol_comments');
	});

	it('a smaller field set reuses the cached larger entry: no fetch, same rows', async () => {
		const larger = queryKeys.userTodos.list({ ...ARGS, fields: planListQuery(null).fieldSetKey });
		client.setQueryData(larger, response('big'));
		savePlanLayout({ ...offeredOff(), priority: true });

		const opts = asOptions(
			useUserTodos(
				() => ARGS,
				() => 1,
			),
		);
		const stop = await mountConsumers(client, opts, 1);
		expect(graphqlRequest).not.toHaveBeenCalled();
		expect(client.getQueryData(opts.queryKey)).toEqual(response('big'));
		stop();
	});

	it('a larger field set does not reuse a smaller entry: one fetch', async () => {
		const smaller = queryKeys.userTodos.list({ ...ARGS, fields: 'PlanCol_priority' });
		client.setQueryData(smaller, response('small'));
		graphqlRequest.mockResolvedValue(response('fetched'));

		const stop = await mountConsumers(
			client,
			asOptions(
				useUserTodos(
					() => ARGS,
					() => 0,
				),
			),
			1,
		);
		expect(graphqlRequest).toHaveBeenCalledTimes(1);
		stop();
	});

	it('does not reuse a larger entry of another filter', async () => {
		const otherFilter = queryKeys.userTodos.list({
			...ARGS,
			filter: { userId: 42, listId: 3 },
			fields: planListQuery(null).fieldSetKey,
		});
		client.setQueryData(otherFilter, response('other'));
		savePlanLayout({ ...offeredOff(), priority: true });
		graphqlRequest.mockResolvedValue(response('fetched'));

		const stop = await mountConsumers(
			client,
			asOptions(
				useUserTodos(
					() => ARGS,
					() => 1,
				),
			),
			1,
		);
		expect(graphqlRequest).toHaveBeenCalledTimes(1);
		stop();
	});
});

describe('eviction: each mutation evicts exactly the keys it changes', () => {
	const seedAll = (keys: QueryKey[]) => {
		for (const k of keys) seed(client, k);
	};

	it('useCreateUserTodo: invalidates every todo list, nothing else', async () => {
		const todo = { id: '9', listId: 3 } as unknown as UserTodoItem;
		graphqlRequest.mockResolvedValueOnce({ createUserTodo: todo });
		const m = asMutation(useCreateUserTodo());
		const unrelated = [ACTIONS, OWNER_LISTS, DETAIL_8, CONTENT_DETAIL, PERSPECTIVES_BY_USER];
		seedAll([LIST_A, LIST_B, LOOKUP_A, ...unrelated]);

		const data = await m.mutationFn({ actionId: 2, listId: 3 });
		m.onSuccess(data, { actionId: 2, listId: 3 });

		expect(data).toEqual(todo);
		const outcome = invalidationOutcome(client, [LIST_A, LIST_B, LOOKUP_A, ...unrelated]);
		expect(outcome.invalidated).toEqual([LIST_A, LIST_B, LOOKUP_A]);
		expect(outcome.untouched).toEqual(unrelated);
	});

	it('useUpdateUserTodo: writes this todo, invalidates the todo lists, leaves other todos alone', async () => {
		const todo = { id: '9' } as unknown as UserTodoItem;
		graphqlRequest.mockResolvedValueOnce({ updateUserTodo: todo });
		const m = asMutation(useUpdateUserTodo());
		const unrelated = [DETAIL_8, ACTIONS, OWNER_LISTS, CONTENT_DETAIL];
		seedAll([DETAIL_9, LIST_A, LIST_B, ...unrelated]);

		const input = { id: 9, status: 'DONE' };
		const data = await m.mutationFn(input);
		m.onSuccess(data, input);

		const outcome = invalidationOutcome(client, [DETAIL_9, LIST_A, LIST_B, ...unrelated]);
		expect(outcome.invalidated).toEqual([LIST_A, LIST_B]);
		expect(outcome.untouched).toEqual([DETAIL_9, ...unrelated]);
		expect(client.getQueryData(DETAIL_9)).toEqual({ userTodoByID: todo });
	});

	it('useDeleteUserTodo: removes the deleted todo detail and invalidates the lists', async () => {
		graphqlRequest.mockResolvedValueOnce({ deleteUserTodo: true });
		const m = asMutation(useDeleteUserTodo());
		const unrelated = [DETAIL_8, ACTIONS, OWNER_LISTS, CONTENT_DETAIL];
		seedAll([DETAIL_9, LIST_A, LIST_B, ...unrelated]);

		const id = await m.mutationFn('9');
		m.onSuccess(id, '9');

		expect(client.getQueryState(DETAIL_9)).toBeUndefined();
		const outcome = invalidationOutcome(client, [LIST_A, LIST_B, ...unrelated]);
		expect(outcome.invalidated).toEqual([LIST_A, LIST_B]);
		expect(outcome.untouched).toEqual(unrelated);
	});

	it('useDeleteUserTodo: a server answer of false is an error, not a silent success', async () => {
		graphqlRequest.mockResolvedValueOnce({ deleteUserTodo: false });
		const m = asMutation(useDeleteUserTodo());
		await expect(m.mutationFn('9')).rejects.toThrow('Delete was not confirmed');
	});

	it('useCreateTodoAction: invalidates the action picker only', async () => {
		graphqlRequest.mockResolvedValueOnce({ createTodoAction: { id: '20', key: 'mentor', label: 'Mentor' } });
		const m = asMutation(useCreateTodoAction());
		const unrelated = [LIST_A, LIST_B, OWNER_LISTS, DETAIL_9, CONTENT_DETAIL];
		seedAll([ACTIONS, ...unrelated]);

		const input = { label: 'Mentor' };
		const data = await m.mutationFn(input);
		m.onSuccess(data, input);

		const outcome = invalidationOutcome(client, [ACTIONS, ...unrelated]);
		expect(outcome.invalidated).toEqual([ACTIONS]);
		expect(outcome.untouched).toEqual(unrelated);
	});

	it('useReorderUserTodoList: invalidates the lists and the reordered todos only', async () => {
		graphqlRequest.mockResolvedValueOnce({ reorderUserTodoList: [{ id: '10' }, { id: '9' }] });
		const m = asMutation(useReorderUserTodoList());
		const unrelated = [DETAIL_8, DETAIL_11, ACTIONS, OWNER_LISTS, CONTENT_DETAIL];
		seedAll([LIST_A, LIST_B, DETAIL_9, DETAIL_10, ...unrelated]);

		const input = { listId: 3, todoIds: [10, 9] };
		const data = await m.mutationFn(input);
		m.onSuccess(data, input);

		const outcome = invalidationOutcome(client, [LIST_A, LIST_B, DETAIL_9, DETAIL_10, ...unrelated]);
		expect(outcome.invalidated).toEqual([LIST_A, LIST_B, DETAIL_9, DETAIL_10]);
		expect(outcome.untouched).toEqual(unrelated);
	});

	it('useCreateUserTodoList: invalidates only the owner’s list collection, not todos', async () => {
		graphqlRequest.mockResolvedValueOnce({ createUserTodoList: { id: '5', user: { id: '42' } } });
		const m = asMutation(useCreateUserTodoList());
		const unrelated = [OTHER_OWNER_LISTS, LIST_A, LIST_B, DETAIL_9, ACTIONS, CONTENT_DETAIL];
		seedAll([OWNER_LISTS, ...unrelated]);

		const input = { name: 'Summer' };
		const data = await m.mutationFn(input);
		m.onSuccess(data, input);

		const outcome = invalidationOutcome(client, [OWNER_LISTS, ...unrelated]);
		expect(outcome.invalidated).toEqual([OWNER_LISTS]);
		expect(outcome.untouched).toEqual(unrelated);
	});

	it('useUpdateUserTodoList: invalidates the owner’s lists, todo lists and todo details', async () => {
		graphqlRequest.mockResolvedValueOnce({ updateUserTodoList: { id: '5', user: { id: '42' } } });
		const m = asMutation(useUpdateUserTodoList());
		const unrelated = [OTHER_OWNER_LISTS, ACTIONS, CONTENT_DETAIL, PERSPECTIVES_BY_USER];
		seedAll([OWNER_LISTS, LIST_A, LIST_B, DETAIL_9, ...unrelated]);

		const input = { id: 5, name: 'Autumn' };
		const data = await m.mutationFn(input);
		m.onSuccess(data, input);

		const outcome = invalidationOutcome(client, [OWNER_LISTS, LIST_A, LIST_B, DETAIL_9, ...unrelated]);
		expect(outcome.invalidated).toEqual([OWNER_LISTS, LIST_A, LIST_B, DETAIL_9]);
		expect(outcome.untouched).toEqual(unrelated);
	});

	it('useDeleteUserTodoList: sends the id and invalidates the owner’s caches it names', async () => {
		graphqlRequest.mockResolvedValueOnce({ deleteUserTodoList: true });
		const m = asMutation(useDeleteUserTodoList());
		const unrelated = [OTHER_OWNER_LISTS, ACTIONS, CONTENT_DETAIL];
		seedAll([OWNER_LISTS, LIST_A, LIST_B, DETAIL_9, ...unrelated]);

		const input = { id: '5', userId: 42 };
		await m.mutationFn(input);
		m.onSuccess(undefined, input);

		expect(graphqlRequest.mock.calls[0][1]).toEqual({ id: '5' });
		const outcome = invalidationOutcome(client, [OWNER_LISTS, LIST_A, LIST_B, DETAIL_9, ...unrelated]);
		expect(outcome.invalidated).toEqual([OWNER_LISTS, LIST_A, LIST_B, DETAIL_9]);
		expect(outcome.untouched).toEqual(unrelated);
	});
});

describe('useUserTodo: the edit dialog reads the full todo', () => {
	const FULL = {
		id: '9',
		priority: 3,
		comments: '<p>Original notes</p>',
		startDate: '2026-11-01',
		endDate: '2026-11-20',
		dueDate: '2026-11-30',
		privacy: 'PRIVATE',
	} as unknown as UserTodoItem;

	it('is keyed on userTodos.detail(id), sends the id with USER_TODO_BY_ID and uses the user-todo staleTime', async () => {
		graphqlRequest.mockResolvedValue({ userTodoByID: FULL });
		const opts = asOptions(useUserTodo(() => '9'));
		expect(opts.queryKey).toEqual(DETAIL_9);
		expect(opts.staleTime).toBe(USER_TODO_STALE_TIME_MS);
		await opts.queryFn();
		expect(graphqlRequest.mock.calls[0][0]).toMatch(/query UserTodoByID\b/);
		expect(graphqlRequest.mock.calls[0][0]).toContain('...UserTodoFields');
		expect(graphqlRequest.mock.calls[0][1]).toEqual({ id: '9' });
	});

	it('does not fetch without an id (create mode, dialog closed)', () => {
		expect(asOptions(useUserTodo(() => null)).enabled).toBe(false);
		expect(asOptions(useUserTodo(() => '9')).enabled).toBe(true);
	});

	it('opening edit on a row fetches the full todo once, with comments and dates the list never selected', async () => {
		// The list is cached on a field set without comments or dates.
		const listKey = queryKeys.userTodos.list({ ...PAGE, fields: 'PlanCol_priority' });
		client.setQueryData(listKey, { userTodos: { items: [{ id: '9', priority: 3 }], pageInfo: {}, totalCount: 1 } });
		graphqlRequest.mockResolvedValue({ userTodoByID: FULL });

		const opts = asOptions(useUserTodo(() => '9'));
		const stop = await mountConsumers(client, opts, 2);
		expect(graphqlRequest).toHaveBeenCalledTimes(1);
		expect(client.getQueryData(DETAIL_9)).toEqual({ userTodoByID: FULL });
		stop();
	});

	it('the hover prefetch fills the same entry with the same staleTime', () => {
		const opts = asOptions(useUserTodo(() => '9'));
		expect(userTodoOptions('9').queryKey).toEqual(opts.queryKey);
		expect(userTodoOptions('9').staleTime).toBe(opts.staleTime);
	});

	it('a hover past 300ms prefetches; opening afterwards makes 0 calls', async () => {
		graphqlRequest.mockResolvedValue({ userTodoByID: FULL });
		vi.useFakeTimers();
		try {
			const hover = createRowHoverPrefetch(usePrefetchUserTodo());
			hover.over('9');
			vi.advanceTimersByTime(299);
			expect(graphqlRequest).not.toHaveBeenCalled();
			vi.advanceTimersByTime(1);
			expect(graphqlRequest).toHaveBeenCalledTimes(1);
		} finally {
			vi.useRealTimers();
		}
		await vi.waitFor(() => expect(client.getQueryData(DETAIL_9)).toBeDefined());

		const stop = await mountConsumers(client, asOptions(useUserTodo(() => '9')), 1);
		expect(graphqlRequest).toHaveBeenCalledTimes(1);
		stop();
	});

	it('after an update on a smaller field set, the list row keeps its fields and gets the new values; reopening costs 0 calls', async () => {
		const listKey = queryKeys.userTodos.list({ ...PAGE, fields: 'PlanCol_priority' });
		const listRow = { id: '9', priority: 3, status: 'NOT_STARTED', percentComplete: 0 };
		const otherRow = { id: '8', priority: 1, status: 'NOT_STARTED', percentComplete: 0 };
		client.setQueryData(listKey, { userTodos: { items: [listRow, otherRow], pageInfo: {}, totalCount: 2 } });
		const saved = { ...FULL, status: 'DONE', percentComplete: 100 } as unknown as UserTodoItem;
		graphqlRequest.mockResolvedValueOnce({ updateUserTodo: saved });

		const m = asMutation(useUpdateUserTodo());
		const input = { id: 9, status: 'DONE', percentComplete: 100 };
		m.onSuccess(await m.mutationFn(input), input);

		const items = (client.getQueryData(listKey) as { userTodos: { items: Record<string, unknown>[] } }).userTodos.items;
		expect(items[0]).toEqual({ ...listRow, ...saved });
		expect(items[0]).toMatchObject({ status: 'DONE', percentComplete: 100, priority: 3 });
		expect(items[1]).toBe(otherRow);
		expect(client.getQueryData(DETAIL_9)).toEqual({ userTodoByID: saved });

		graphqlRequest.mockClear();
		const stop = await mountConsumers(client, asOptions(useUserTodo(() => '9')), 1);
		expect(graphqlRequest).not.toHaveBeenCalled();
		stop();
	});
});
