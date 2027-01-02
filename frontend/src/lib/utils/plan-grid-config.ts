/**
 * Plan grid column metadata: the single source of truth for the Plan table's
 * columns (labels, sort keys, widths and responsive tiers), plus the pure
 * formatters the cells use. Mirrors `grid-config.ts`'s `COLUMNS` pattern for
 * the Activity grid. Nothing here touches the DOM.
 */
import type { ColDef, ICellRendererParams, ValueFormatterParams, ValueGetterParams } from '@ag-grid-community/core';
import type { ColumnFragment } from '#lib/queries/fieldSelection/index.js';
import type { ColumnLayout } from './columnLayouts';
import type { TodoPrivacy, UserTodoItem, UserTodoSortBy, UserTodoStatus } from '#lib/queries/userTodos/index.js';
import { contentTypeLabel, type ResponsiveTier } from './grid-config';
import { EMPTY_VALUE } from './formatting';
import { headerMinWidth } from './grid-header-width';
import { PLAN_HEADER_CHROME } from './grid-theme';
import { ratingToDisplay } from './ratings';
import { addPerspectiveDisabledReason, type TodoFocusField } from './plan-todo-helpers';
import { planItemCellRenderer } from './planItemCellRenderer';
import { planContentLabel } from './plan-content-label';
import { PLAN_COLUMN_FRAGMENTS as F } from './planColumnFragments';

export { planContentLabel };

export type PlanColId =
	| 'action'
	| 'content'
	| 'type'
	| 'priority'
	| 'status'
	| 'percentComplete'
	| 'startDate'
	| 'endDate'
	| 'dueDate'
	| 'list'
	| 'privacy'
	| 'comments'
	| 'addPerspective';

export interface PlanColumnMeta {
	colId: PlanColId;
	/** Header text. */
	label: string;
	/** Fixed width, or the floor for a flex column. */
	minWidth: number;
	/** `flex` for the columns that absorb spare width; omitted for fixed-width columns. */
	flex?: number;
	/** The tier from which the column shows (xs = every tier). */
	minTier: ResponsiveTier;
	/** Whether the header is clickable outside list mode (list mode is ordered by position, so never sortable). */
	sortable: boolean;
	/**
	 * The API sort key sent when this is the first sorted column. Omitted = sorted client-side by AG Grid,
	 * over the loaded page only, and the server falls back to its default order (CREATED_AT DESC).
	 */
	serverSort?: UserTodoSortBy;
	/** The Edit Todo field a click on this column's cell focuses; omitted to keep the dialog's default focus. */
	editField?: TodoFocusField;
	/** Column-chooser visibility: 'data' (the user can hide or show it), 'none' (pinned, always shown). */
	picker: 'data' | 'none';
	/**
	 * The fields this column reads beyond the Plan base (PLAN_BASE). Omitted when the base already
	 * holds them: the pinned columns, and the ones the card list reads too.
	 */
	data?: ColumnFragment;
}

/** Column order = header order. Widths sum to ~1.5k px at lg, so the grid scrolls sideways on small screens. */
export const PLAN_COLUMNS: readonly PlanColumnMeta[] = [
	{
		colId: 'action',
		label: 'Action',
		minWidth: 140,
		minTier: 'xs',
		sortable: true,
		editField: 'action',
		picker: 'none',
	},
	{
		colId: 'content',
		label: 'Item',
		minWidth: 200,
		flex: 2,
		minTier: 'xs',
		sortable: true,
		editField: 'name',
		picker: 'none',
	},
	{ colId: 'type', label: 'Type', minWidth: 140, minTier: 'md', sortable: true, editField: 'name', picker: 'data' },
	{
		colId: 'priority',
		label: 'Priority',
		minWidth: 84,
		minTier: 'xs',
		sortable: true,
		serverSort: 'PRIORITY',
		editField: 'priority',
		picker: 'data',
		data: F.priority,
	},
	{
		colId: 'status',
		label: 'Status',
		minWidth: 110,
		minTier: 'sm',
		sortable: false,
		editField: 'status',
		picker: 'data',
	},
	{
		colId: 'percentComplete',
		label: '% Complete',
		minWidth: 100,
		minTier: 'md',
		sortable: true,
		editField: 'percentComplete',
		picker: 'data',
	},
	{
		colId: 'startDate',
		label: 'Start',
		minWidth: 100,
		minTier: 'lg',
		sortable: true,
		editField: 'startDate',
		picker: 'data',
		data: F.startDate,
	},
	{
		colId: 'endDate',
		label: 'End',
		minWidth: 100,
		minTier: 'lg',
		sortable: true,
		editField: 'endDate',
		picker: 'data',
		data: F.endDate,
	},
	{
		colId: 'dueDate',
		label: 'Due',
		minWidth: 100,
		minTier: 'md',
		sortable: true,
		serverSort: 'DUE_DATE',
		editField: 'dueDate',
		picker: 'data',
		data: F.dueDate,
	},
	{
		colId: 'list',
		label: 'List',
		minWidth: 140,
		minTier: 'md',
		sortable: true,
		serverSort: 'LIST_POSITION',
		editField: 'list',
		picker: 'data',
	},
	{
		colId: 'privacy',
		label: 'Privacy',
		minWidth: 90,
		minTier: 'lg',
		sortable: false,
		editField: 'privacy',
		picker: 'data',
		data: F.privacy,
	},
	{
		colId: 'comments',
		label: 'Comments',
		minWidth: 160,
		flex: 1,
		minTier: 'lg',
		sortable: true,
		editField: 'comments',
		picker: 'data',
		data: F.comments,
	},
	{ colId: 'addPerspective', label: 'Perspective', minWidth: 120, minTier: 'sm', sortable: false, picker: 'data' },
];

/**
 * The colIds whose data the Plan list fetches, in column order: the pinned columns, the layout's
 * shown columns (unknown colIds dropped) and every column it has no entry for (the default is on,
 * so a column added after the layout was saved is fetched when it shows); or every column when
 * there is no saved layout. The responsive tier is not consulted: a resize must never fetch.
 */
export function planChosenColIds(layout: ColumnLayout | null): PlanColId[] {
	return PLAN_COLUMNS.filter((c) => c.picker === 'none' || !layout || layout[c.colId] !== false).map((c) => c.colId);
}

const TIER_RANK: Record<ResponsiveTier, number> = { xs: 0, sm: 1, md: 2, lg: 3 };

/** The columns that show at a tier, in header order. */
export function planColumnsForTier(tier: ResponsiveTier): PlanColId[] {
	return PLAN_COLUMNS.filter((c) => TIER_RANK[c.minTier] <= TIER_RANK[tier]).map((c) => c.colId);
}

/**
 * The columns the grid shows: those of the tier that are also chosen (planChosenColIds). The tier
 * hides narrow-screen columns; the chooser hides the rest. Pinned columns are always chosen.
 */
export function planVisibleColIds(tier: ResponsiveTier, chosen: readonly PlanColId[]): PlanColId[] {
	const picked = new Set(chosen);
	return planColumnsForTier(tier).filter((id) => picked.has(id));
}

/** Every Plan colId, for toggling visibility at a tier change. */
export const PLAN_COL_IDS: readonly PlanColId[] = PLAN_COLUMNS.map((c) => c.colId);

/** The API sort for a sortable column, or null when the column has no server sort. */
export function serverSortFor(colId: string): UserTodoSortBy | null {
	return PLAN_COLUMNS.find((c) => c.colId === colId)?.serverSort ?? null;
}

/** One column's sort as AG Grid's column state reports it (`sort` null/absent = unsorted). */
export interface ColumnSortState {
	colId: string;
	sort?: 'asc' | 'desc' | null;
	sortIndex?: number | null;
}

/**
 * The server sort for a grid's column state: the first sorted column (lowest `sortIndex`, so the
 * primary sort of a multi-sort) when that column has a server key, else null. A client-only first
 * sort gives null, so the server falls back to its default order and AG Grid sorts the page itself.
 */
export function serverSortFromColumnState(
	state: readonly ColumnSortState[],
): { sortBy: UserTodoSortBy; sortOrder: 'ASC' | 'DESC' } | null {
	const first = state.filter((c) => c.sort).sort((a, b) => (a.sortIndex ?? 0) - (b.sortIndex ?? 0))[0];
	if (!first?.sort) return null;
	const sortBy = serverSortFor(first.colId);
	return sortBy ? { sortBy, sortOrder: first.sort === 'asc' ? 'ASC' : 'DESC' } : null;
}

/** The Edit Todo field to focus for a click on a column's cell, or null for the dialog's default. */
export function editFieldFor(colId: string | undefined): TodoFocusField | null {
	return PLAN_COLUMNS.find((c) => c.colId === colId)?.editField ?? null;
}

// ---------------------------------------------------------------------------
// Formatters
// ---------------------------------------------------------------------------

/** Shown for any empty value. */

const STATUS_LABELS: Record<UserTodoStatus, string> = {
	NOT_STARTED: 'Not started',
	IN_PROGRESS: 'In progress',
	DONE: 'Done',
	DROPPED: 'Dropped',
};

export function planStatusLabel(status: UserTodoStatus | null | undefined): string {
	return status ? (STATUS_LABELS[status] ?? EMPTY_VALUE) : EMPTY_VALUE;
}

export function planPercentLabel(percent: number | null | undefined): string {
	if (percent === null || percent === undefined || !Number.isFinite(percent)) return EMPTY_VALUE;
	return `${Math.min(100, Math.max(0, Math.round(percent)))}%`;
}

/** Priority is stored on the 0-10000 rating scale; display it with the shared rating helper. */
export function planPriorityLabel(priority: number | null | undefined): string {
	if (priority === null || priority === undefined) return EMPTY_VALUE;
	return ratingToDisplay(priority);
}

/**
 * A YYYY-MM-DD date (as the API sends it) shown as e.g. "Oct 10, 2026". Parsed
 * as a calendar date, not via `new Date(iso)`, which reads it as UTC midnight
 * and shows the previous day west of UTC.
 */
export function planDateLabel(iso: string | null | undefined): string {
	if (!iso) return EMPTY_VALUE;
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
	if (!match) return EMPTY_VALUE;
	const [, y, m, d] = match;
	const date = new Date(Number(y), Number(m) - 1, Number(d));
	if (Number.isNaN(date.getTime())) return EMPTY_VALUE;
	return date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function planListLabel(list: { name: string } | null, position: number | null): string {
	if (!list) return EMPTY_VALUE;
	return position === null ? list.name : `${list.name} · ${position}`;
}

export function planPrivacyLabel(privacy: TodoPrivacy | null | undefined): string {
	if (!privacy) return EMPTY_VALUE;
	return privacy === 'PRIVATE' ? 'Private' : 'Public';
}

/** The content's type as the Activity Type column labels it, or a dash for a free-text todo. */
export function planTypeLabel(todo: Pick<UserTodoItem, 'content'>): string {
	const type = todo.content?.contentType;
	return type ? contentTypeLabel(type.toLowerCase()) : EMPTY_VALUE;
}

/** Plain-text preview of the rich-text comments: tags stripped, whitespace collapsed, cut at `max` characters. */
export function planCommentsPreview(html: string | null | undefined, max = 80): string {
	if (!html) return '';
	const text = html
		.replace(/<[^>]*>/g, ' ')
		.replace(/&nbsp;/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	if (text.length <= max) return text;
	return `${text.slice(0, max - 1).trimEnd()}…`;
}

// ---------------------------------------------------------------------------
// AG Grid column definitions
// ---------------------------------------------------------------------------

/** Cell value for the "Add perspective" column; the action is opened by the grid's cell-click handler. */
export const ADD_PERSPECTIVE_LABEL = 'Add';

/**
 * Column definitions for the Plan grid. `listMode` turns on drag-to-reorder
 * on the Action column (rows are then in list order). `tier` sets the initial
 * `hide` flags; the grid's responsive effect keeps them in step afterwards.
 */
export function buildPlanColumnDefs(listMode: boolean, tier: ResponsiveTier = 'lg'): ColDef<UserTodoItem>[] {
	const shown = new Set(planColumnsForTier(tier));
	const metaFor = (colId: PlanColId): PlanColumnMeta => {
		const meta = PLAN_COLUMNS.find((c) => c.colId === colId);
		if (!meta) throw new Error(`Unknown plan column ${colId}`);
		return meta;
	};

	const sizing = (colId: PlanColId): Partial<ColDef<UserTodoItem>> => {
		const meta = metaFor(colId);
		// Never narrower than the whole heading + sort arrow, as on the Activity grid. Uses the
		// column's own sortability, not list mode's, so widths don't change when list mode toggles.
		const minWidth = Math.max(
			meta.minWidth,
			headerMinWidth(meta.label, { filter: false, sortable: meta.sortable }, PLAN_HEADER_CHROME),
		);
		return meta.flex !== undefined ? { flex: meta.flex, minWidth } : { width: minWidth, minWidth };
	};

	const common = (colId: PlanColId): ColDef<UserTodoItem> => {
		const meta = metaFor(colId);
		return {
			colId,
			headerName: meta.label,
			// In list mode the order is the list position (and what drag-reorder writes), so no header sorts.
			sortable: meta.sortable && !listMode,
			hide: !shown.has(colId),
			...sizing(colId),
		};
	};

	return [
		{
			...common('action'),
			valueGetter: (p: ValueGetterParams<UserTodoItem>) => p.data?.action.label ?? '',
			// The leftmost column carries the drag handle, in list mode only (rows are then in list order).
			// A plain boolean, not a function: AG Grid reserves room for the handle whenever rowDrag is a
			// function, even one that returns false, which squeezed this column's text outside list mode.
			rowDrag: listMode,
		},
		{
			...common('content'),
			valueGetter: (p: ValueGetterParams<UserTodoItem>) => (p.data ? planContentLabel(p.data) : ''),
			cellRenderer: (p: ICellRendererParams<UserTodoItem>) => (p.data ? planItemCellRenderer(p.data) : ''),
		},
		{
			...common('type'),
			valueGetter: (p: ValueGetterParams<UserTodoItem>) => (p.data ? planTypeLabel(p.data) : ''),
		},
		{
			...common('priority'),
			valueGetter: (p: ValueGetterParams<UserTodoItem>) => p.data?.priority ?? null,
			valueFormatter: (p: ValueFormatterParams<UserTodoItem, number | null>) => planPriorityLabel(p.value),
		},
		{
			...common('status'),
			valueGetter: (p: ValueGetterParams<UserTodoItem>) => p.data?.status ?? null,
			valueFormatter: (p: ValueFormatterParams<UserTodoItem, UserTodoStatus | null>) => planStatusLabel(p.value),
		},
		{
			...common('percentComplete'),
			valueGetter: (p: ValueGetterParams<UserTodoItem>) => p.data?.percentComplete ?? null,
			valueFormatter: (p: ValueFormatterParams<UserTodoItem, number | null>) => planPercentLabel(p.value),
		},
		{
			...common('startDate'),
			valueGetter: (p: ValueGetterParams<UserTodoItem>) => p.data?.startDate ?? null,
			valueFormatter: (p: ValueFormatterParams<UserTodoItem, string | null>) => planDateLabel(p.value),
		},
		{
			...common('endDate'),
			valueGetter: (p: ValueGetterParams<UserTodoItem>) => p.data?.endDate ?? null,
			valueFormatter: (p: ValueFormatterParams<UserTodoItem, string | null>) => planDateLabel(p.value),
		},
		{
			...common('dueDate'),
			valueGetter: (p: ValueGetterParams<UserTodoItem>) => p.data?.dueDate ?? null,
			valueFormatter: (p: ValueFormatterParams<UserTodoItem, string | null>) => planDateLabel(p.value),
		},
		{
			...common('list'),
			valueGetter: (p: ValueGetterParams<UserTodoItem>) =>
				p.data ? planListLabel(p.data.list, p.data.listPosition) : '',
		},
		{
			...common('privacy'),
			valueGetter: (p: ValueGetterParams<UserTodoItem>) => p.data?.privacy ?? null,
			valueFormatter: (p: ValueFormatterParams<UserTodoItem, TodoPrivacy | null>) => planPrivacyLabel(p.value),
		},
		{
			...common('comments'),
			valueGetter: (p: ValueGetterParams<UserTodoItem>) => planCommentsPreview(p.data?.comments),
		},
		{
			...common('addPerspective'),
			valueGetter: (p: ValueGetterParams<UserTodoItem>) =>
				p.data && addPerspectiveDisabledReason(p.data) === null ? ADD_PERSPECTIVE_LABEL : EMPTY_VALUE,
			tooltipValueGetter: (p) =>
				p.data ? (addPerspectiveDisabledReason(p.data) ?? 'Add a perspective on this content') : undefined,
		},
	];
}
