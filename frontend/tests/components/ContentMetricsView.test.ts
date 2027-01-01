import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import AgGridSvelte5Component from 'ag-grid-svelte5';
import ContentMetricsView from '#lib/components/perspectives/ContentMetricsView.svelte';
import type { ContentMetricsRow, MetricCell } from '#lib/queries/metrics/index.js';
import { DEFAULT_PERSPECTIVES_URL_STATE, type PerspectivesUrlState } from '#lib/utils/perspectivesMetrics/urlState.js';

const authState = vi.hoisted(() => ({ isLoaded: true, userId: 'user_1' as string | null }));
const metrics = vi.hoisted(() => ({ rows: [] as unknown[], placeholder: true }));

vi.mock('ag-grid-svelte5', () => ({
	default: vi.fn(() => ({ $$: {}, $set: vi.fn(), $on: vi.fn(), $destroy: vi.fn() })),
}));
vi.mock('#lib/auth/useAuthState.js', () => ({ useAuthState: () => authState }));
vi.mock('#lib/utils/responsive.svelte.js', () => ({ useCardMode: () => ({ current: false }) }));
vi.mock('#lib/queries/metrics/useContentMetrics.js', () => ({
	useContentMetrics: () => ({
		data: { contentMetrics: { items: metrics.rows, pageInfo: undefined, totalCount: metrics.rows.length } },
		isPending: false,
		isError: false,
		isPlaceholderData: metrics.placeholder,
		refetch: vi.fn(),
	}),
}));

function makeCell(value: number): MetricCell {
	return { value, n: 6, lowSample: false, mine: null, all: null } as MetricCell;
}

function makeRow(cells: MetricCell[]): ContentMetricsRow {
	return {
		contributors: 6,
		minePerspectiveID: null,
		minePrivacy: null,
		cells,
		content: {
			id: '42',
			name: 'Gödel, Escher, Bach',
			displayTitle: 'Gödel, Escher, Bach',
			contentType: 'BOOK',
		},
	} as unknown as ContentMetricsRow;
}

function stateWith(patch: Partial<PerspectivesUrlState>): PerspectivesUrlState {
	return { ...DEFAULT_PERSPECTIVES_URL_STATE, ...patch };
}

function callbacks() {
	return {
		onUpdateState: vi.fn(),
		onDrillDown: vi.fn(),
		onOpenDetails: vi.fn(),
		onOpenPerspective: vi.fn(),
		measuresOpen: false,
		onOpenMeasures: vi.fn(),
		onCloseMeasures: vi.fn(),
	};
}

/** The grid options the view last handed to AG Grid (captured through its mocked component). */
function lastGridOptions(): Record<string, (...args: never[]) => unknown> {
	const calls = vi.mocked(AgGridSvelte5Component).mock.calls as unknown as Array<
		[unknown, { gridOptions: Record<string, (...args: never[]) => unknown> }]
	>;
	const last = calls.at(-1);
	if (!last) throw new Error('AG Grid was not rendered');
	return last[1].gridOptions;
}

beforeEach(() => {
	authState.isLoaded = true;
	authState.userId = 'user_1';
	metrics.placeholder = true;
	metrics.rows = [makeRow([makeCell(7400), makeCell(2000)])];
	vi.mocked(AgGridSvelte5Component).mockClear();
});

afterEach(() => {
	document.body.replaceChildren();
});

describe('ContentMetricsView while new columns load', () => {
	it('keeps the range of a measure just added, which the grid has not drawn yet', async () => {
		const cbs = callbacks();
		const before = stateWith({ cols: ['QUALITY', 'AGREEMENT'] });
		const { rerender } = render(ContentMetricsView, {
			props: { ...cbs, urlState: before, viewerId: 'v1' },
		});

		// The rows still on screen are for the old columns; the URL already asks for CLARITY.
		const added = stateWith({
			cols: ['QUALITY', 'AGREEMENT', 'CLARITY'],
			ranges: [{ metric: 'CLARITY', min: 5 }],
		});
		await rerender({ ...cbs, urlState: added, viewerId: 'v1' });

		const gridOptions = lastGridOptions();
		await (gridOptions.onFilterChanged as (e: unknown) => void)({
			api: {
				getDisplayedRowCount: () => 1,
				getFilterModel: () => ({ type: { filterType: 'set', values: ['youtube_video'] } }),
			},
		});

		const rangePatches = cbs.onUpdateState.mock.calls.map(([patch]) => patch).filter((p) => 'ranges' in p);
		expect(rangePatches).toEqual([]);
	});

	it('does not write filter changes the grid makes on its own back to the URL', async () => {
		metrics.placeholder = false;
		const cbs = callbacks();
		const { rerender } = render(ContentMetricsView, {
			props: { ...cbs, urlState: stateWith({ cols: ['QUALITY', 'AGREEMENT'] }), viewerId: 'v1' },
		});
		await rerender({
			...cbs,
			urlState: stateWith({ cols: ['QUALITY', 'AGREEMENT', 'CLARITY'], ranges: [{ metric: 'CLARITY', min: 5 }] }),
			viewerId: 'v1',
		});

		// The grid has just drawn CLARITY but not yet applied its filter.
		await (lastGridOptions().onFilterChanged as (e: unknown) => void)({
			source: 'api',
			api: { getDisplayedRowCount: () => 1, getFilterModel: () => ({}) },
		});

		expect(cbs.onUpdateState).not.toHaveBeenCalled();
	});

	it('reads the cell, and the aggregator, of the column on screen', async () => {
		const cbs = callbacks();
		const { rerender } = render(ContentMetricsView, {
			props: { ...cbs, urlState: stateWith({ cols: ['QUALITY', 'AGREEMENT'] }), viewerId: 'v1' },
		});
		await rerender({
			...cbs,
			urlState: stateWith({ cols: ['AGREEMENT', 'QUALITY'], aggs: { QUALITY: 'MAX' } }),
			viewerId: 'v1',
		});

		const cellEl = document.createElement('div');
		cellEl.className = 'ag-cell';
		document.body.append(cellEl);
		const row = metrics.rows[0] as ContentMetricsRow;
		await (lastGridOptions().onCellClicked as (e: unknown) => void)({
			colDef: { colId: 'QUALITY' },
			data: row,
			event: { target: cellEl },
		});

		const dialog = screen.getByRole('dialog', { name: 'Quality details' });
		expect(dialog).toHaveTextContent('Average Quality: 7.4');
	});
});

describe('ContentMetricsView measures dialog Apply', () => {
	// CLARITY is a breakout measure: not a rollup column, so the dialog has no input for its range.
	const breakoutRange = stateWith({
		cols: ['QUALITY', 'AGREEMENT'],
		aggs: { CLARITY: 'COUNT' },
		ranges: [{ metric: 'CLARITY', min: 3 }],
	});

	it('keeps a range on a metric outside the rollup columns, with its aggregator', async () => {
		const cbs = callbacks();
		render(ContentMetricsView, {
			props: { ...cbs, urlState: breakoutRange, viewerId: 'v1', measuresOpen: true },
		});

		await fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

		expect(cbs.onUpdateState).toHaveBeenCalledWith(
			expect.objectContaining({ ranges: [{ metric: 'CLARITY', min: 3 }], aggs: { CLARITY: 'COUNT' } }),
		);
	});

	it('drops a range whose measure switches from count to average', async () => {
		const cbs = callbacks();
		render(ContentMetricsView, {
			props: {
				...cbs,
				urlState: stateWith({
					cols: ['QUALITY', 'CLARITY'],
					aggs: { CLARITY: 'COUNT' },
					ranges: [{ metric: 'CLARITY', min: 5 }],
				}),
				viewerId: 'v1',
				measuresOpen: true,
			},
		});

		await fireEvent.change(screen.getByRole('combobox', { name: /clarity measure/i }), {
			target: { value: 'AVG' },
		});
		await fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

		// As an average, 5 would still be a valid rating; the count range must not carry over.
		expect(cbs.onUpdateState).toHaveBeenCalledWith(expect.objectContaining({ ranges: [], aggs: {} }));
	});

	it('drops that range when the reader clears ranges', async () => {
		const cbs = callbacks();
		render(ContentMetricsView, {
			props: { ...cbs, urlState: breakoutRange, viewerId: 'v1', measuresOpen: true },
		});

		await fireEvent.click(screen.getByRole('button', { name: 'Clear ranges' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

		expect(cbs.onUpdateState).toHaveBeenCalledWith(expect.objectContaining({ ranges: [], aggs: {} }));
	});
});

describe('ContentMetricsView sign-in prompt', () => {
	const prompt = 'Sign in to see your own ratings by content';

	it('does not ask a signed-in viewer to sign in while Me is still loading', () => {
		authState.isLoaded = true;
		authState.userId = 'user_1';
		render(ContentMetricsView, {
			props: { ...callbacks(), urlState: stateWith({ scope: 'MINE' }), viewerId: null },
		});
		expect(screen.queryByText(prompt)).toBeNull();
	});

	it('asks a signed-out viewer to sign in on Mine', () => {
		authState.isLoaded = true;
		authState.userId = null;
		render(ContentMetricsView, {
			props: { ...callbacks(), urlState: stateWith({ scope: 'MINE' }), viewerId: null },
		});
		expect(screen.getByText(prompt)).toBeInTheDocument();
	});

	it('waits for auth before deciding the viewer is signed out', () => {
		authState.isLoaded = false;
		authState.userId = null;
		render(ContentMetricsView, {
			props: { ...callbacks(), urlState: stateWith({ scope: 'MINE' }), viewerId: null },
		});
		expect(screen.queryByText(prompt)).toBeNull();
	});
});
