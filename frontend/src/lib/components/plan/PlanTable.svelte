<script lang="ts">
	import AgGridSvelte5Component from 'ag-grid-svelte5';
	import { ClientSideRowModelModule } from '@ag-grid-community/client-side-row-model';
	import type {
		CellClickedEvent,
		CellMouseOverEvent,
		GridOptions,
		RowDragEndEvent,
		SortChangedEvent,
	} from '@ag-grid-community/core';
	import type { UserTodoItem, UserTodoSortBy } from '#lib/queries/userTodos/index.js';
	import { PLAN_GRID_THEME } from '#lib/utils/grid-theme.js';
	import { emptyCellClassRules } from '#lib/utils/grid-empty.js';
	import { createGridHandle } from '#lib/utils/gridHandle.svelte.js';
	import EmptyAware from '#lib/components/EmptyAware.svelte';
	import { useCardMode, useResponsiveTier } from '#lib/utils/responsive.svelte.js';
	import {
		buildPlanColumnDefs,
		editFieldFor,
		PLAN_COL_IDS,
		planContentLabel,
		planListLabel,
		planPercentLabel,
		planStatusLabel,
		planTypeLabel,
		planVisibleColIds,
		serverSortFromColumnState,
		type PlanColId,
	} from '#lib/utils/plan-grid-config.js';
	import { addPerspectiveDisabledReason, type TodoFocusField } from '#lib/utils/plan-todo-helpers.js';

	/**
	 * PlanTable: the user's todos in an AG Grid (or a stacked card list below
	 * 860px, the same breakpoint as the Activity table). Presentational: it
	 * reports clicks, sorts and drag-reorders and leaves the data to its parent.
	 */
	let {
		rows,
		chosen,
		listMode = false,
		onOpen,
		onAddPerspective,
		onSortChange,
		onReorder,
		onHoverTodo,
	}: {
		rows: UserTodoItem[];
		/** The columns the user's layout shows (planChosenColIds); the tier may still hide some. */
		chosen: readonly PlanColId[];
		/** True when one list is selected: rows are in list order and can be dragged. */
		listMode?: boolean;
		/** `field`: the clicked cell's form field, for the dialog to focus (none from the card list). */
		onOpen: (todo: UserTodoItem, field?: TodoFocusField | null) => void;
		onAddPerspective: (todo: UserTodoItem) => void;
		/** The server sort for the first sorted column, or null when none applies. */
		onSortChange: (sort: { sortBy: UserTodoSortBy; sortOrder: 'ASC' | 'DESC' } | null) => void;
		/** New order (todo ids, top to bottom) after a drag in list mode. */
		onReorder: (todoIds: number[]) => void;
		/** The todo under the pointer (grid row or card), or null when the pointer leaves it. */
		onHoverTodo?: (todoId: string | null) => void;
	} = $props();

	const grid = createGridHandle<UserTodoItem>();
	const responsive = useResponsiveTier();
	const card = useCardMode();
	const tier = $derived(responsive.current);
	const cardMode = $derived(card.current);

	const modules = [ClientSideRowModelModule];
	const theme = PLAN_GRID_THEME;

	function buildGridOptions(inListMode: boolean): GridOptions<UserTodoItem> {
		return {
			// Initial visibility is left to the tier effect below, so this doesn't read `tier`.
			columnDefs: buildPlanColumnDefs(inListMode),
			defaultColDef: { cellClassRules: emptyCellClassRules },
			getRowId: (params) => params.data.id,
			rowDragManaged: true,
			animateRows: false,
			overlayNoRowsTemplate:
				'<div class="py-12 text-center text-muted-foreground">No Todos here yet. Use Add Todo to start a plan.</div>',
			...grid.options(),
			onSortChanged: (event: SortChangedEvent<UserTodoItem>) => {
				onSortChange(serverSortFromColumnState(event.api.getColumnState()));
			},
			onCellMouseOver: (event: CellMouseOverEvent<UserTodoItem>) => {
				if (event.data) onHoverTodo?.(event.data.id);
			},
			onCellMouseOut: () => onHoverTodo?.(null),
			onCellClicked: (event: CellClickedEvent<UserTodoItem>) => {
				const todo = event.data;
				if (!todo) return;
				if (event.colDef.colId === 'addPerspective') {
					if (addPerspectiveDisabledReason(todo) === null) onAddPerspective(todo);
					return;
				}
				onOpen(todo, editFieldFor(event.colDef.colId));
			},
			onRowDragEnd: (event: RowDragEndEvent<UserTodoItem>) => {
				const ids: number[] = [];
				event.api.forEachNodeAfterFilterAndSort((node) => {
					if (node.data) ids.push(Number(node.data.id));
				});
				onReorder(ids);
			},
		};
	}

	// Rebuilt only when list mode flips: the grid is keyed on it below and remounts,
	// because rowDrag is read once per column definition.
	const gridOptions = $derived(buildGridOptions(listMode));

	// Unmounting the grid (card mode) leaves a stale API behind; clear it so the effects
	// below don't call into a destroyed grid.
	$effect(() => {
		if (cardMode) grid.detach();
	});

	// Column visibility: the responsive tier's columns that the layout also chooses. Re-applied on
	// every grid ready, since a remounted grid starts from the column defs' own hide flags.
	$effect(() => {
		const shown = new Set(planVisibleColIds(tier, chosen));
		if (!grid.ready) return;
		// A frame later: column APIs throw when called straight from grid ready (see gridHandle).
		return grid.afterFrame((api) => {
			// Client sorts on these columns need fields that can be omitted from the list query.
			const hiddenClientSorts = api
				.getColumnState()
				.flatMap(({ colId, sort }) =>
					sort && (colId === 'comments' || colId === 'startDate' || colId === 'endDate') && !shown.has(colId)
						? [{ colId, sort: null }]
						: [],
				);
			if (hiddenClientSorts.length) api.applyColumnState({ state: hiddenClientSorts });
			api.setColumnsVisible(
				PLAN_COL_IDS.filter((id) => shown.has(id)),
				true,
			);
			api.setColumnsVisible(
				PLAN_COL_IDS.filter((id) => !shown.has(id)),
				false,
			);
		});
	});
</script>

{#if cardMode}
	<ul class="flex flex-col gap-2" data-testid="plan-card-list">
		{#each rows as todo (todo.id)}
			{@const reason = addPerspectiveDisabledReason(todo)}
			<li
				class="border-border bg-card text-card-foreground flex flex-col gap-2 rounded-lg border p-3"
				onpointerenter={() => onHoverTodo?.(todo.id)}
				onpointerleave={() => onHoverTodo?.(null)}
			>
				<button type="button" class="flex flex-col gap-1 text-left" onclick={() => onOpen(todo)}>
					<span class="font-medium">{planContentLabel(todo)}</span>
					{#if todo.content}
						<span class="text-muted-foreground text-xs" data-testid="plan-card-type">{planTypeLabel(todo)}</span>
					{/if}
					<span class="text-muted-foreground text-xs">
						{todo.action.label} · <EmptyAware text={planStatusLabel(todo.status)} /> · <EmptyAware
							text={planPercentLabel(todo.percentComplete)}
						/>
					</span>
					{#if todo.list}
						<span class="text-muted-foreground text-xs">
							<EmptyAware text={planListLabel(todo.list, todo.listPosition)} />
						</span>
					{/if}
				</button>
				<button
					type="button"
					class="text-primary self-start text-sm underline disabled:cursor-not-allowed disabled:opacity-50 disabled:no-underline"
					disabled={reason !== null}
					title={reason ?? 'Add a perspective on this content'}
					onclick={() => onAddPerspective(todo)}
				>
					Add perspective
				</button>
			</li>
		{:else}
			<li class="text-muted-foreground py-12 text-center">No Todos here yet. Use Add Todo to start a plan.</li>
		{/each}
	</ul>
{:else}
	{#key listMode}
		<div
			data-testid="plan-grid-container"
			class="h-[70vh] min-h-80"
			style="--ag-row-height: 49px; --ag-header-height: 36px;"
		>
			<AgGridSvelte5Component {gridOptions} rowData={rows} {theme} {modules} />
		</div>
	{/key}
{/if}
