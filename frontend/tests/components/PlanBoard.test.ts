import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/svelte';
import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { toast } from 'svelte-sonner';
import PlanBoard from '#lib/components/plan/PlanBoard.svelte';
import { preloadLazy } from '../helpers/warmUp';
import type { ColumnLayout } from '#lib/utils/columnLayouts.js';
import type { UserTodoItem, UserTodoListItem, UserTodosArgs } from '#lib/queries/userTodos/index.js';

const mocks = vi.hoisted(() => ({
	/** The args getter PlanBoard handed to useUserTodos; re-read after each selection. */
	todosArgs: null as null | (() => UserTodosArgs),
	/** The committed layout getter PlanBoard handed to useUserTodos. */
	layout: null as null | (() => ColumnLayout | null),
	/** The props PlanTable handed to the grid (its callbacks are driven by the tests). */
	gridProps: null as null | { gridOptions: Record<string, (...a: unknown[]) => void> },
	/** The content id PlanBoard asked useContentDetails for. */
	detailsId: null as null | (() => string | null),
	/** What USER_TODO_BY_ID answers per id; an id missing here is still loading. */
	fullTodos: new Map<string, unknown>(),
	/** Ids whose USER_TODO_BY_ID fetch failed. */
	failingTodos: new Set<string>(),
	/** Ids whose USER_TODO_BY_ID fetch is running (a retry after a failure). */
	fetchingTodos: new Set<string>(),
	/** The todo id PlanBoard asked useUserTodo for. */
	editId: null as null | (() => string | null),
	prefetchTodo: vi.fn(),
	updateTodo: vi.fn(),
	/** Holds 'on' while the todo list shows the previous page as a new key (sort, columns) fetches. */
	todosPlaceholder: new Set<string>(),
}));

vi.mock('ag-grid-svelte5', () => ({
	default: vi.fn((_anchor: unknown, props: typeof mocks.gridProps) => {
		mocks.gridProps = props;
	}),
}));

vi.mock('#lib/components/CommentsEditor.svelte', async () => {
	const mod = await import('../helpers/FakeCommentsEditor.svelte');
	return { default: mod.default };
});

vi.mock('svelte-sonner', () => ({
	toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));

vi.mock('#lib/queries/userTodos/useUserTodos.js', () => ({
	useUserTodos: vi.fn((args: () => UserTodosArgs, layout: () => ColumnLayout | null) => {
		mocks.todosArgs = args;
		mocks.layout = layout;
		return {
			data: { userTodos: { items: [], pageInfo: { hasNextPage: false }, totalCount: 0 } },
			isPending: false,
			isError: false,
			get isPlaceholderData() {
				return mocks.todosPlaceholder.has('on');
			},
		};
	}),
}));

const LISTS: UserTodoListItem[] = [
	{
		id: '3',
		user: { id: '7', username: 'ada' },
		name: 'Reading',
		description: null,
		privacy: 'PUBLIC',
		createdAt: '2026-10-01T00:00:00Z',
		updatedAt: '2026-10-01T00:00:00Z',
	},
];

vi.mock('#lib/queries/userTodos/useUserTodoLists.js', () => ({
	useUserTodoLists: vi.fn(() => ({ data: { userTodoLists: LISTS }, isPending: false })),
}));

vi.mock('#lib/queries/userTodos/useReorderUserTodoList.js', () => ({
	useReorderUserTodoList: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
}));

vi.mock('#lib/queries/perspectives/useMyPerspectives.js', () => ({
	useMyPerspectives: vi.fn(() => ({ data: undefined })),
}));

vi.mock('#lib/queries/userTodos/useCreateUserTodoList.js', () => ({
	useCreateUserTodoList: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
}));

vi.mock('#lib/queries/userTodos/useUpdateUserTodoList.js', () => ({
	useUpdateUserTodoList: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
}));

vi.mock('#lib/queries/userTodos/useDeleteUserTodoList.js', () => ({
	useDeleteUserTodoList: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
}));

vi.mock('#lib/queries/userTodos/useCreateUserTodo.js', () => ({
	useCreateUserTodo: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
}));

vi.mock('#lib/queries/userTodos/useUpdateUserTodo.js', () => ({
	useUpdateUserTodo: vi.fn(() => ({ mutateAsync: mocks.updateTodo, isPending: false })),
}));

vi.mock('#lib/queries/userTodos/useUserTodo.js', () => ({
	useUserTodo: vi.fn((id: () => string | null) => {
		mocks.editId = id;
		return {
			get data() {
				const current = id();
				const todo = current === null ? undefined : mocks.fullTodos.get(current);
				return todo === undefined ? undefined : { userTodoByID: todo };
			},
			get isPending() {
				const current = id();
				return current !== null && !mocks.fullTodos.has(current) && !mocks.failingTodos.has(current);
			},
			get isError() {
				const current = id();
				return current !== null && mocks.failingTodos.has(current);
			},
			get fetchStatus() {
				const current = id();
				return current !== null && mocks.fetchingTodos.has(current) ? 'fetching' : 'idle';
			},
			get isSuccess() {
				const current = id();
				return current !== null && mocks.fullTodos.has(current) && !mocks.failingTodos.has(current);
			},
			get isStale() {
				const current = id();
				return current !== null && mocks.fetchingTodos.has(current);
			},
		};
	}),
	usePrefetchUserTodo: vi.fn(() => mocks.prefetchTodo),
}));

vi.mock('#lib/queries/userTodos/useTodoActions.js', () => ({
	useTodoActions: vi.fn(() => ({ data: { todoActions: [] }, isPending: false })),
}));

vi.mock('#lib/queries/userTodos/useCreateTodoAction.js', () => ({
	useCreateTodoAction: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
}));

vi.mock('#lib/queries/content/useContentDetails.js', () => ({
	useContentDetails: vi.fn((id: () => string | null) => {
		mocks.detailsId = id;
		return {
			get data() {
				const current = id();
				return current
					? {
							contentByID: {
								id: current,
								name: 'A great video',
								url: null,
								channelTitle: null,
								contentType: 'YOUTUBE_VIDEO',
								viewCount: null,
								likeCount: null,
								length: null,
								lengthUnits: null,
								publishedAt: null,
								updatedAt: '2026-10-01T00:00:00Z',
								description: null,
								tags: null,
							},
						}
					: undefined;
			},
			isPending: false,
		};
	}),
}));

// The details modal's own hooks (it loads lazily from "View content").
vi.mock('#lib/auth/useAuthState.js', () => ({
	useAuthState: () => ({ isLoaded: true, userId: null }),
}));
vi.mock('#lib/queries/content/useContentAggregates.js', () => ({
	useContentAggregates: vi.fn(() => ({ data: undefined, isLoading: false })),
}));
vi.mock('#lib/queries/content/useWebsitePages.js', () => ({
	useWebsitePages: vi.fn(() => ({ data: undefined, isPending: false, isError: false })),
}));
vi.mock('#lib/queries/content/useUpdateSourceData.js', () => ({
	useUpdateSourceData: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
}));
vi.mock('#lib/queries/bible/useSetPassageDisplayTitle.js', () => ({
	useSetPassageDisplayTitle: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
}));

vi.mock('#lib/queries/content/useContentPicker.js', () => ({
	useContentPicker: vi.fn(() => ({ data: { content: { items: [] } }, isPending: false })),
}));

// PlanBoard renders these through {#await import(...)}. Load them up front, so a
// findBy* below waits on the UI, not on Vite transforming the module (#728).
preloadLazy(
	() => import('#lib/components/ContentDetailsModal.svelte'),
	() => import('#lib/components/PerspectivePopover.svelte'),
);

const USER_ID = 7;

beforeEach(() => {
	// Reactive, so a todo that arrives (or fails) after the click re-renders the board.
	mocks.fullTodos = new SvelteMap();
	mocks.failingTodos = new SvelteSet();
	mocks.fetchingTodos = new SvelteSet();
	mocks.todosPlaceholder = new SvelteSet();
	localStorage.clear();
	vi.mocked(toast.error).mockClear();
	mocks.editId = null;
	mocks.prefetchTodo.mockReset();
	mocks.updateTodo.mockReset();
	mocks.updateTodo.mockResolvedValue({});
});

/** The variables PlanBoard would send right now, for the current selection. */
function currentArgs(): UserTodosArgs {
	if (!mocks.todosArgs) throw new Error('useUserTodos was not called');
	return mocks.todosArgs();
}

function choose(value: string) {
	fireEvent.change(screen.getByLabelText('Show'), { target: { value } });
}

describe('PlanBoard: a loading cue while the list shows the previous page', () => {
	it('shows no cue on fresh data', () => {
		render(PlanBoard, { props: { userId: USER_ID } });
		expect(screen.queryByRole('status')).toBeNull();
	});

	it('shows the cue while the previous page stands in (a column added, a new sort), and hides it when the data arrives', async () => {
		render(PlanBoard, { props: { userId: USER_ID } });
		mocks.todosPlaceholder.add('on');
		expect(await screen.findByRole('status')).toHaveTextContent(/updating/i);
		mocks.todosPlaceholder.delete('on');
		await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
	});
});

describe('PlanBoard: the Unlisted and single-list views are filtered by the server', () => {
	beforeEach(() => {
		mocks.todosArgs = null;
		render(PlanBoard, { props: { userId: USER_ID } });
	});

	it('opens on "All My Todos", the picker default', () => {
		const picker = screen.getByLabelText('Show') as HTMLSelectElement;
		expect(picker.selectedOptions[0]).toHaveTextContent('All My Todos');
		expect(picker.value).toBe('all');
	});

	it('starts with every todo of the signed-in user, in no list order', () => {
		expect(currentArgs().filter).toEqual({ userId: USER_ID });
		expect(currentArgs().sortBy).toBe('CREATED_AT');
	});

	it('Unlisted sends unlisted: true for the owner, not a client-side filter', () => {
		choose('unlisted');

		expect(currentArgs().filter).toEqual({ userId: USER_ID, unlisted: true });
		expect(currentArgs().filter).not.toHaveProperty('listId');
	});

	it('one list sends that listId and orders by list position', () => {
		choose('list:3');

		expect(currentArgs().filter).toEqual({ userId: USER_ID, listId: 3 });
		expect(currentArgs().filter).not.toHaveProperty('unlisted');
		expect(currentArgs().sortBy).toBe('LIST_POSITION');
		expect(currentArgs().sortOrder).toBe('ASC');
	});

	describe('a header sort', () => {
		function sortBy(colId: string, sort: 'asc' | 'desc') {
			mocks.gridProps?.gridOptions.onSortChanged({
				api: { getColumnState: () => [{ colId, sort, sortIndex: 0 }] },
			});
		}

		it('is sent to the server', () => {
			sortBy('priority', 'desc');
			expect(currentArgs().sortBy).toBe('PRIORITY');
			expect(currentArgs().sortOrder).toBe('DESC');
		});

		it('on a client-only column (Item) sends no server sort, so the server keeps its default order', () => {
			sortBy('priority', 'desc');
			sortBy('content', 'asc');
			expect(currentArgs().sortBy).toBe('CREATED_AT');
			expect(currentArgs().sortOrder).toBe('DESC');
		});

		it('survives moving between All and Unlisted, which share one grid', () => {
			sortBy('priority', 'desc');
			choose('unlisted');
			expect(currentArgs().sortBy).toBe('PRIORITY');
		});

		it('is dropped when the grid is rebuilt for a list, so the next All view matches its blank header', () => {
			sortBy('priority', 'desc');
			choose('list:3');
			expect(currentArgs().sortBy).toBe('LIST_POSITION');

			choose('all');
			expect(currentArgs().sortBy).toBe('CREATED_AT');
		});
	});

	it('switching back to All drops both filters', () => {
		choose('list:3');
		choose('unlisted');
		choose('all');

		expect(currentArgs().filter).toEqual({ userId: USER_ID });
	});
});

describe('PlanBoard: Add Todo', () => {
	it('opens the Add Todo dialog with the item picker', async () => {
		mocks.todosArgs = null;
		render(PlanBoard, { props: { userId: USER_ID } });

		fireEvent.click(screen.getByRole('button', { name: 'Add Todo' }));

		expect(await screen.findByRole('heading', { name: 'Add Todo' })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Not in Perspectize' })).toBeInTheDocument();
	});
});

function todoRow(overrides: Partial<UserTodoItem> = {}): UserTodoItem {
	return {
		id: '5',
		user: { id: String(USER_ID), username: 'ada' },
		content: { id: '9', name: 'A great video' },
		name: null,
		action: { id: '2', key: 'consume', label: 'Consume', description: '', typicalSequence: 2, isPreset: true },
		priority: null,
		status: 'NOT_STARTED',
		percentComplete: 0,
		startDate: null,
		endDate: null,
		dueDate: null,
		comments: null,
		privacy: 'PUBLIC',
		list: null,
		listPosition: null,
		createdAt: '2026-10-01T00:00:00Z',
		updatedAt: '2026-10-01T00:00:00Z',
		...overrides,
	};
}

/** A grid cell click, as AG Grid reports it to PlanTable. By default the full todo is the row itself, loaded. */
function clickCell(colId: string, todo: UserTodoItem, full: UserTodoItem | null = todo) {
	if (!mocks.gridProps) throw new Error('grid not mounted');
	if (full) mocks.fullTodos.set(full.id, full);
	mocks.gridProps.gridOptions.onCellClicked({ data: todo, colDef: { colId } });
}

describe("PlanBoard: a cell click opens Edit Todo on that cell's field", () => {
	it('a Status cell focuses Status', async () => {
		render(PlanBoard, { props: { userId: USER_ID } });
		clickCell('status', todoRow());

		expect(await screen.findByRole('heading', { name: 'Edit Todo' })).toBeInTheDocument();
		await waitFor(() => expect(document.activeElement).toBe(document.querySelector('#todo-status')));
	});

	it('a Due cell focuses Due', async () => {
		render(PlanBoard, { props: { userId: USER_ID } });
		clickCell('dueDate', todoRow());

		await waitFor(() => expect(document.activeElement).toBe(document.querySelector('#todo-due')));
	});
});

describe('PlanBoard: View content', () => {
	it('closes Edit Todo and opens the content details on the same page', async () => {
		render(PlanBoard, { props: { userId: USER_ID } });
		clickCell('action', todoRow());
		fireEvent.click(await screen.findByRole('button', { name: 'View content' }));

		await waitFor(() => expect(screen.queryByRole('heading', { name: 'Edit Todo' })).not.toBeInTheDocument());
		expect(mocks.detailsId?.()).toBe('9');
		expect(await screen.findByText('A great video')).toBeInTheDocument();
	});
});

describe('PlanBoard: Edit Todo opens from the full todo, not the list row', () => {
	/** The full todo as USER_TODO_BY_ID returns it. */
	const FULL = todoRow({
		priority: 4000,
		comments: '<p>Original notes</p>',
		startDate: '2026-11-01',
		endDate: '2026-11-20',
		dueDate: '2026-11-30',
		privacy: 'PRIVATE',
	});

	/** A row of a list cached on a field set without comments, dates or privacy. */
	function slimRow(): UserTodoItem {
		const { comments, startDate, endDate, dueDate, privacy, ...rest } = FULL;
		void [comments, startDate, endDate, dueDate, privacy];
		return rest as UserTodoItem;
	}

	it('asks useUserTodo for the clicked todo only while the dialog is open', async () => {
		render(PlanBoard, { props: { userId: USER_ID } });
		expect(mocks.editId?.()).toBeNull();

		clickCell('status', slimRow(), FULL);
		expect(mocks.editId?.()).toBe('5');
		expect(await screen.findByRole('heading', { name: 'Edit Todo' })).toBeInTheDocument();
	});

	it('saving any change sends the original comments and dates from the full todo, never null', async () => {
		render(PlanBoard, { props: { userId: USER_ID } });
		clickCell('status', slimRow(), FULL);
		await screen.findByRole('heading', { name: 'Edit Todo' });

		fireEvent.change(document.querySelector('#todo-status')!, { target: { value: 'IN_PROGRESS' } });
		fireEvent.click(screen.getByRole('button', { name: 'Save' }));

		await waitFor(() => expect(mocks.updateTodo).toHaveBeenCalledTimes(1));
		expect(mocks.updateTodo.mock.calls[0][0]).toMatchObject({
			id: 5,
			status: 'IN_PROGRESS',
			comments: '<p>Original notes</p>',
			startDate: '2026-11-01',
			endDate: '2026-11-20',
			dueDate: '2026-11-30',
			privacy: 'PRIVATE',
			priority: 4000,
		});
	});

	it('shows nothing while the full todo loads (no form built from the row)', async () => {
		render(PlanBoard, { props: { userId: USER_ID } });
		clickCell('status', slimRow(), null);

		await Promise.resolve();
		expect(screen.queryByRole('heading', { name: 'Edit Todo' })).not.toBeInTheDocument();
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

		// And it does show once the full todo arrives, so the absence above was the gate.
		mocks.fullTodos.set(FULL.id, FULL);
		expect(await screen.findByRole('heading', { name: 'Edit Todo' })).toBeInTheDocument();
	});

	it('a successful read of a missing todo reports the load failure', async () => {
		render(PlanBoard, { props: { userId: USER_ID } });
		clickCell('status', slimRow(), null);
		mocks.fullTodos.set(FULL.id, null);
		await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't load this item. Try again."));
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		expect(mocks.editId?.()).toBeNull();
	});

	it('waits for fresh details before mounting, then keeps form edits during refetches', async () => {
		render(PlanBoard, { props: { userId: USER_ID } });
		mocks.fetchingTodos.add(FULL.id);
		clickCell('status', slimRow(), { ...FULL, priority: 1 });
		await waitFor(() => expect(mocks.editId?.()).toBe(FULL.id));
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

		mocks.fullTodos.set(FULL.id, FULL);
		mocks.fetchingTodos.delete(FULL.id);
		const heading = await screen.findByRole('heading', { name: 'Edit Todo' });
		await fireEvent.change(document.querySelector('#todo-status')!, { target: { value: 'IN_PROGRESS' } });
		mocks.fetchingTodos.add(FULL.id);
		await waitFor(() => expect(screen.getByRole('heading', { name: 'Edit Todo' })).toBe(heading));
		expect(document.querySelector('#todo-status')).toHaveValue('IN_PROGRESS');
	});

	it('a failed fetch says so, opens nothing, and a second click on the same row retries', async () => {
		render(PlanBoard, { props: { userId: USER_ID } });
		mocks.failingTodos.add(FULL.id);
		clickCell('status', slimRow(), null);

		await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't load this item. Try again."));
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		expect(mocks.editId?.()).toBeNull();

		mocks.failingTodos.delete(FULL.id);
		clickCell('status', slimRow(), FULL);
		expect(mocks.editId?.()).toBe('5');
		expect(await screen.findByRole('heading', { name: 'Edit Todo' })).toBeInTheDocument();
		expect(toast.error).toHaveBeenCalledOnce();
	});

	it('an error while a retry is already fetching shows no toast and keeps waiting', async () => {
		render(PlanBoard, { props: { userId: USER_ID } });
		mocks.failingTodos.add(FULL.id);
		mocks.fetchingTodos.add(FULL.id);
		clickCell('status', slimRow(), null);

		await new Promise((r) => setTimeout(r, 20));
		expect(toast.error).not.toHaveBeenCalled();
		expect(mocks.editId?.()).toBe('5');

		// The retry succeeds: the dialog opens, so its state was kept.
		mocks.failingTodos.delete(FULL.id);
		mocks.fetchingTodos.delete(FULL.id);
		mocks.fullTodos.set(FULL.id, FULL);
		expect(await screen.findByRole('heading', { name: 'Edit Todo' })).toBeInTheDocument();
	});

	it('a failed background refetch leaves an open form alone', async () => {
		render(PlanBoard, { props: { userId: USER_ID } });
		clickCell('status', slimRow(), FULL);
		await screen.findByRole('heading', { name: 'Edit Todo' });

		// TanStack keeps the data on a failed refetch: isError with the todo still there.
		mocks.failingTodos.add(FULL.id);
		await new Promise((r) => setTimeout(r, 20));
		expect(screen.getByRole('heading', { name: 'Edit Todo' })).toBeInTheDocument();
		expect(toast.error).not.toHaveBeenCalled();
	});

	it('Add Todo still opens at once, with no todo fetch', async () => {
		render(PlanBoard, { props: { userId: USER_ID } });
		fireEvent.click(screen.getByRole('button', { name: 'Add Todo' }));

		expect(await screen.findByRole('heading', { name: 'Add Todo' })).toBeInTheDocument();
		expect(mocks.editId?.()).toBeNull();
	});
});

describe('PlanBoard: a row hover prefetches the full todo', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	function hover(todo: UserTodoItem) {
		mocks.gridProps!.gridOptions.onCellMouseOver({ data: todo });
	}

	it('a hover resting 300ms prefetches that todo', () => {
		render(PlanBoard, { props: { userId: USER_ID } });
		hover(todoRow());
		vi.advanceTimersByTime(299);
		expect(mocks.prefetchTodo).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1);
		expect(mocks.prefetchTodo).toHaveBeenCalledWith('5');
	});

	it('a pointer that leaves before 300ms prefetches nothing', () => {
		render(PlanBoard, { props: { userId: USER_ID } });
		hover(todoRow());
		mocks.gridProps!.gridOptions.onCellMouseOut({});
		vi.advanceTimersByTime(300);
		expect(mocks.prefetchTodo).not.toHaveBeenCalled();
	});
});

describe('PlanBoard: the Columns chooser', () => {
	afterEach(async () => {
		// bits-ui's Dialog schedules a body scroll-lock cleanup after unmount; let it run while `document` exists.
		cleanup();
		await new Promise((r) => setTimeout(r, 50));
	});

	it('offers a Columns button that opens the chooser, with no Action or Item checkbox', async () => {
		render(PlanBoard, { props: { userId: USER_ID } });
		await fireEvent.click(screen.getByRole('button', { name: 'Columns' }));

		expect(await screen.findByRole('heading', { name: 'Columns' })).toBeInTheDocument();
		expect(screen.getByLabelText('Comments')).toBeInTheDocument();
		expect(screen.queryByLabelText('Action')).toBeNull();
		expect(screen.queryByLabelText('Item')).toBeNull();
	});

	it('closing with a change updates the layout read by the list query', async () => {
		render(PlanBoard, { props: { userId: USER_ID } });
		expect(mocks.layout?.()).toBeNull();
		await fireEvent.click(screen.getByRole('button', { name: 'Columns' }));
		await fireEvent.click(await screen.findByLabelText('Comments'));
		expect(mocks.layout?.()).toBeNull();
		await fireEvent.click(screen.getByRole('button', { name: 'Done' }));

		await waitFor(() => expect(screen.queryByRole('heading', { name: 'Columns' })).toBeNull());
		expect(JSON.parse(localStorage.getItem('perspectize:planColumns:v1') ?? 'null')).toMatchObject({
			comments: false,
		});
		expect(mocks.layout?.()).toMatchObject({ comments: false });
	});

	it('is not offered in the card list (below 860px); the tests above find it with the grid', () => {
		const original = window.matchMedia;
		try {
			window.matchMedia = ((query: string) =>
				({
					matches: /max-width/.test(query),
					media: query,
					addEventListener: vi.fn(),
					removeEventListener: vi.fn(),
				}) as unknown as MediaQueryList) as typeof window.matchMedia;
			render(PlanBoard, { props: { userId: USER_ID } });
			expect(screen.queryByRole('button', { name: 'Columns' })).toBeNull();
		} finally {
			window.matchMedia = original;
		}
	});

	it('closing with no change saves nothing', async () => {
		render(PlanBoard, { props: { userId: USER_ID } });
		await fireEvent.click(screen.getByRole('button', { name: 'Columns' }));
		await screen.findByLabelText('Comments');
		await fireEvent.click(screen.getByRole('button', { name: 'Done' }));

		await waitFor(() => expect(screen.queryByRole('heading', { name: 'Columns' })).toBeNull());
		expect(localStorage.getItem('perspectize:planColumns:v1')).toBeNull();
		expect(mocks.layout?.()).toBeNull();
	});
});
