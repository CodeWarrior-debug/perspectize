<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { Button } from '#lib/components/shadcn/index.js';
	import SlidersHorizontalIcon from '@lucide/svelte/icons/sliders-horizontal';
	import LoaderCircleIcon from '@lucide/svelte/icons/loader-circle';
	import LazyLoadError from '#lib/components/LazyLoadError.svelte';
	import ColumnPickerDialog from '#lib/components/ColumnPickerDialog.svelte';
	import { createPlanColumnChooser } from '#lib/components/plan/planColumnChooser.svelte.js';
	import PlanTable from '#lib/components/plan/PlanTable.svelte';
	import ListSwitcher from '#lib/components/plan/ListSwitcher.svelte';
	import TodoDialog from '#lib/components/plan/TodoDialog.svelte';
	import { useContentDetails } from '#lib/queries/content/useContentDetails.js';
	import { useUserTodos } from '#lib/queries/userTodos/useUserTodos.js';
	import { usePrefetchUserTodo, useUserTodo } from '#lib/queries/userTodos/useUserTodo.js';
	import { createRowHoverPrefetch } from '#lib/utils/rowHoverPrefetch.js';
	import { useCardMode } from '#lib/utils/responsive.svelte.js';
	import { useUserTodoLists } from '#lib/queries/userTodos/useUserTodoLists.js';
	import { useReorderUserTodoList } from '#lib/queries/userTodos/useReorderUserTodoList.js';
	import { useViewerPerspectives } from '#lib/queries/perspectives/viewerPerspectives.js';
	import type { PerspectiveItem } from '#lib/queries/perspectives/index.js';
	import type { UserTodoItem, UserTodoSortBy } from '#lib/queries/userTodos/index.js';
	import { filterForSelection, type ListSelection, type TodoFocusField } from '#lib/utils/plan-todo-helpers.js';

	/**
	 * PlanBoard: the signed-in user's plan. Owns the query, the list selection and
	 * the dialogs. Mounted only once the user id is known, so the todo query never
	 * runs without an owner filter.
	 */
	let { userId }: { userId: number } = $props();

	/** One page. The Plan page does not page further yet; the footer says so when more exist. */
	const PAGE_SIZE = 100;

	let selection = $state<ListSelection>({ kind: 'all' });
	let userSort = $state<{ sortBy: UserTodoSortBy; sortOrder: 'ASC' | 'DESC' } | null>(null);
	const listMode = $derived(selection.kind === 'list');
	const chooser = createPlanColumnChooser();
	// The card list (below 860px) shows fixed fields, so it offers no column chooser (as the Library).
	const card = useCardMode();

	const todosQuery = useUserTodos(
		() => ({
			first: PAGE_SIZE,
			includeTotalCount: true,
			// One list is ordered by position (the order drag-reorder writes); otherwise the header sort.
			sortBy: selection.kind === 'list' ? 'LIST_POSITION' : (userSort?.sortBy ?? 'CREATED_AT'),
			sortOrder: selection.kind === 'list' ? 'ASC' : (userSort?.sortOrder ?? 'DESC'),
			filter: filterForSelection(userId, selection),
		}),
		() => chooser.layout,
	);

	const listsQuery = useUserTodoLists(() => userId);
	const lists = $derived(listsQuery.data?.userTodoLists ?? []);
	const reorder = useReorderUserTodoList();
	const myPerspectives = useViewerPerspectives(() => userId);
	const perspectivesByContentId = $derived(myPerspectives.byContent);

	// The server already applied the selection's filter, so the page is the rows.
	const rows = $derived(todosQuery.data?.userTodos.items ?? []);
	const totalCount = $derived(todosQuery.data?.userTodos.totalCount ?? null);
	const hasMore = $derived(todosQuery.data?.userTodos.pageInfo.hasNextPage ?? false);

	// ---- Dialogs -------------------------------------------------------------

	let dialogOpen = $state(false);
	/** The todo being edited, or null in create mode. */
	let editId = $state<string | null>(null);
	let dialogFocusField = $state<TodoFocusField | null>(null);

	// A list row holds only its columns' fields, so Edit Todo opens from the full todo: a form
	// built from the row would save the fields it lacks (comments, dates) as null. Fetched only
	// while the dialog is open; a row hover usually has it cached already.
	const editQuery = useUserTodo(() => (dialogOpen ? editId : null));
	let editTodo = $state<UserTodoItem | null>(null);
	const rowHover = createRowHoverPrefetch(usePrefetchUserTodo());

	// A failed fetch would leave the dialog "open" with nothing shown, so a click on the same row
	// would change nothing. Say so and close, so the next click retries. A failed background refetch
	// of a todo already in the form (editTodo set) leaves the form alone.
	$effect(() => {
		if (!dialogOpen || editId === null || editTodo !== null) return;
		if (editQuery.fetchStatus !== 'idle') return;
		const detail = editQuery.data?.userTodoByID;
		if (editQuery.isSuccess && !editQuery.isStale && detail?.id === editId) {
			editTodo = detail;
			return;
		}
		if (!editQuery.isError && !(editQuery.isSuccess && detail === null)) return;
		toast.error("Couldn't load this item. Try again.");
		dialogOpen = false;
		editId = null;
	});

	function hoverTodo(id: string | null) {
		if (id === null) rowHover.out();
		else rowHover.over(id);
	}

	function openCreate() {
		editTodo = null;
		editId = null;
		dialogFocusField = null;
		dialogOpen = true;
	}

	function openEdit(todo: UserTodoItem, field: TodoFocusField | null = null) {
		editTodo = null;
		editId = todo.id;
		dialogFocusField = field;
		dialogOpen = true;
	}

	// "View content": the Edit Todo dialog closes first so the two dialogs never stack (as on Activity).
	let detailsContentId = $state<string | null>(null);
	const detailsQuery = useContentDetails(() => detailsContentId);

	function viewContent(content: { id: string }) {
		dialogOpen = false;
		detailsContentId = content.id;
	}

	let popoverOpen = $state(false);
	let popoverContent = $state<{ id: number; name: string } | null>(null);

	function openAddPerspective(todo: UserTodoItem) {
		if (!todo.content) return;
		popoverContent = { id: Number(todo.content.id), name: todo.content.name };
		popoverOpen = true;
	}

	// ---- Sorting and reordering ---------------------------------------------

	/** The grid is rebuilt when list mode flips (see PlanTable), which clears its header sort; drop ours too. */
	function selectFilter(next: ListSelection) {
		if ((next.kind === 'list') !== (selection.kind === 'list')) userSort = null;
		selection = next;
	}

	function handleReorder(ids: number[]) {
		if (selection.kind !== 'list') return;
		const current = rows.map((r) => Number(r.id));
		if (ids.length === current.length && ids.every((id, i) => id === current[i])) return;
		reorder.mutate(
			{ listId: selection.id, todoIds: ids },
			{
				onError: (err) => toast.error(err instanceof Error ? err.message : 'Could not reorder the list'),
			},
		);
	}
</script>

<section class="flex flex-col gap-4">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<h1 class="text-2xl font-semibold tracking-tight">Plan</h1>
		<div class="flex items-center gap-2">
			<!-- The previous page stands in while a new sort or column set fetches (a new column reads "—" until then). -->
			{#if todosQuery.isPlaceholderData}
				<span role="status" class="text-muted-foreground flex items-center gap-1.5 text-sm">
					<LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" />
					Updating…
				</span>
			{/if}
			{#if !card.current}
				<Button type="button" variant="outline" onclick={() => (chooser.open = true)}>
					<SlidersHorizontalIcon class="size-4" />
					Columns
				</Button>
			{/if}
			<Button type="button" onclick={openCreate}>Add Todo</Button>
		</div>
	</div>

	<ListSwitcher {lists} {selection} {userId} onSelect={selectFilter} />

	{#if todosQuery.isPending}
		<p class="text-muted-foreground py-12 text-center">Loading your plan…</p>
	{:else if todosQuery.isError}
		<p role="alert" class="text-destructive py-12 text-center">Could not load your plan. Try again shortly.</p>
	{:else}
		<PlanTable
			{rows}
			chosen={chooser.chosen}
			{listMode}
			onOpen={openEdit}
			onHoverTodo={hoverTodo}
			onAddPerspective={openAddPerspective}
			onSortChange={(next) => (userSort = next)}
			onReorder={handleReorder}
		/>
		{#if hasMore}
			<p class="text-muted-foreground text-sm">
				Showing the first {PAGE_SIZE} of {totalCount ?? 'many'} Todos.
			</p>
		{/if}
	{/if}
</section>

<!-- In edit mode, nothing shows until the full todo has loaded: the dialog builds its form once, on mount. -->
{#if dialogOpen && (editId === null || editTodo !== null)}
	<TodoDialog
		bind:open={dialogOpen}
		todo={editTodo}
		focusField={dialogFocusField}
		onViewContent={viewContent}
		{lists}
		defaultListId={selection.kind === 'list' ? selection.id : null}
	/>
{/if}

<!-- Column chooser: ticks are a draft, committed on close. Mounted only while open, so bits-ui's
     body scroll-lock never lingers. -->
{#if chooser.open}
	<ColumnPickerDialog bind:open={chooser.open} {...chooser.dialogProps} />
{/if}

<!-- The same details view as Activity, loaded only when "View content" is used. -->
{#if detailsContentId !== null}
	{#await import('#lib/components/ContentDetailsModal.svelte') then { default: ContentDetailsModal }}
		<ContentDetailsModal
			content={detailsQuery.data?.contentByID ?? null}
			open
			onClose={() => (detailsContentId = null)}
		/>
	{:catch}
		<LazyLoadError what="the content details" floating />
	{/await}
{/if}

<!-- Lazy, like ContentLibrary: the Tiptap-based editor only loads when a perspective is opened. -->
{#if popoverOpen && popoverContent !== null}
	{#await import('#lib/components/PerspectivePopover.svelte') then { default: PerspectivePopover }}
		<PerspectivePopover
			contentId={popoverContent.id}
			contentName={popoverContent.name}
			existingPerspective={perspectivesByContentId.get(String(popoverContent.id))?.[0] ?? null}
			{userId}
			bind:open={popoverOpen}
			onClose={() => {
				popoverOpen = false;
			}}
		/>
	{:catch}
		<LazyLoadError what="the perspective editor" floating />
	{/await}
{/if}
