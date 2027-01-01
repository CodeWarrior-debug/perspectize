import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import ContentMetricsCards from '#lib/components/perspectives/ContentMetricsCards.svelte';
import MetricAggregatorMenu from '#lib/components/perspectives/MetricAggregatorMenu.svelte';
import MetricCellTooltip from '#lib/components/perspectives/MetricCellTooltip.svelte';
import PerspectivesListCards from '#lib/components/perspectives/PerspectivesListCards.svelte';
import type { ContentMetricsRow, MetricCell, PerspectivesPageRow } from '#lib/queries/metrics/index.js';

function makeRect(): DOMRect {
	return {
		x: 120,
		y: 80,
		left: 120,
		top: 80,
		right: 200,
		bottom: 104,
		width: 80,
		height: 24,
		toJSON: () => ({}),
	} as DOMRect;
}

function makeCell(overrides: Partial<MetricCell> = {}): MetricCell {
	return {
		value: 7400,
		n: 6,
		lowSample: false,
		mine: 8500,
		all: {
			count: 6,
			avg: 7400,
			median: 7500,
			min: 2000,
			max: 9500,
			stddev: 2700,
		},
		...overrides,
	};
}

function makeContentRow(overrides: Partial<ContentMetricsRow> = {}): ContentMetricsRow {
	return {
		contributors: 6,
		minePerspectiveID: 'p-1',
		minePrivacy: 'PUBLIC',
		cells: [
			makeCell({ value: 8000, n: 6 }),
			makeCell({ value: 6500, n: 6 }),
			makeCell({ value: 9000, n: 4 }),
			makeCell({ value: 7200, n: 2, lowSample: true }),
		],
		content: {
			id: '42',
			name: 'Gödel, Escher, Bach',
			url: null,
			contentType: 'BOOK',
			addedByUserID: '7',
			channelTitle: null,
			publishedAt: null,
			displayTitle: 'Gödel, Escher, Bach',
			privacy: 'PUBLIC',
			movie: null,
			book: null,
			webPage: null,
			customFields: null,
			createdAt: '2026-10-01T00:00:00Z',
			updatedAt: '2026-10-01T00:00:00Z',
			addedBy: { id: '7', username: 'ada' },
			primaryCategory: null,
		},
		...overrides,
	};
}

function makePerspectiveRow(overrides: Partial<PerspectivesPageRow> = {}): PerspectivesPageRow {
	return {
		id: '901',
		userID: '7',
		contentID: '42',
		quality: 9000,
		agreement: 8000,
		importance: 8500,
		confidence: 7000,
		like: null,
		review: '<p>A playful meditation on self-reference.</p>',
		privacy: 'PRIVATE',
		description: null,
		customFields: null,
		feelings: [{ emoji: '🤯', label: 'Mind-blown', intensity: 9000, note: null }],
		createdAt: '2026-10-01T00:00:00Z',
		updatedAt: '2026-10-02T12:00:00Z',
		metricValues: [],
		user: { id: '7', username: 'ada' },
		content: {
			id: '42',
			name: 'Gödel, Escher, Bach',
			url: null,
			contentType: 'BOOK',
			channelTitle: null,
			displayTitle: 'Gödel, Escher, Bach',
			privacy: 'PUBLIC',
			movie: null,
			book: null,
			webPage: null,
			customFields: null,
		},
		...overrides,
	};
}

describe('MetricAggregatorMenu', () => {
	it('renders all 6 aggregators (without Sum), selects, applies to all, and closes on Escape', async () => {
		const onSelect = vi.fn();
		const onApplyAll = vi.fn();
		const onClose = vi.fn();

		render(MetricAggregatorMenu, {
			props: {
				metric: 'QUALITY',
				current: 'AVG',
				anchorRect: makeRect(),
				onSelect,
				onApplyAll,
				onClose,
			},
		});

		const items = screen.getAllByRole('menuitemradio');
		expect(items).toHaveLength(6);
		expect(screen.queryByText(/^Sum$/i)).toBeNull();
		for (const label of ['Average', 'Median', 'Count', 'Std dev', 'Minimum', 'Maximum']) {
			expect(screen.getByText(label)).toBeInTheDocument();
		}

		await fireEvent.click(screen.getByRole('menuitemradio', { name: /Median/i }));
		expect(onSelect).toHaveBeenCalledWith('MEDIAN');

		await fireEvent.click(screen.getByRole('button', { name: 'Apply Average to all columns' }));
		expect(onApplyAll).toHaveBeenCalledWith('AVG');

		await fireEvent.keyDown(document, { key: 'Escape' });
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it('leaves the chip that opened it to its own click, and closes on any other outside press', async () => {
		const onClose = vi.fn();
		const chip = document.createElement('button');
		chip.dataset.aggChip = 'QUALITY';
		document.body.append(chip);

		render(MetricAggregatorMenu, {
			props: {
				metric: 'QUALITY',
				current: 'AVG',
				anchorRect: makeRect(),
				onSelect: vi.fn(),
				onApplyAll: vi.fn(),
				onClose,
			},
		});

		await fireEvent.mouseDown(chip);
		expect(onClose).not.toHaveBeenCalled();

		await fireEvent.mouseDown(document.body);
		expect(onClose).toHaveBeenCalledTimes(1);
		chip.remove();
	});
});

describe('MetricCellTooltip', () => {
	it('leaves the cell it is pinned to to its own click, and closes on any other outside press', async () => {
		const onClose = vi.fn();
		const cellEl = document.createElement('div');
		cellEl.className = 'ag-cell';
		document.body.append(cellEl);

		render(MetricCellTooltip, {
			props: {
				row: makeContentRow(),
				metric: 'QUALITY',
				aggregator: 'AVG',
				cell: makeCell(),
				scope: 'EVERYONE',
				anchorRect: makeRect(),
				anchorEl: cellEl,
				pinned: true,
				onEnter: vi.fn(),
				onLeave: vi.fn(),
				onClose,
				onDrillDown: vi.fn(),
			},
		});

		await fireEvent.mouseDown(cellEl);
		expect(onClose).not.toHaveBeenCalled();

		await fireEvent.mouseDown(document.body);
		expect(onClose).toHaveBeenCalledTimes(1);
		cellEl.remove();
	});

	it('renders gatherAll aggregates, Mine under EVERYONE scope, contested & small-sample notes, and drill-down', async () => {
		const onDrillDown = vi.fn();
		const row = makeContentRow();
		const cell = makeCell({
			value: 7400,
			n: 2,
			lowSample: true,
			mine: 8500,
			all: {
				count: 2,
				avg: 7400,
				median: 7500,
				min: 2000,
				max: 9500,
				stddev: 2700,
			},
		});

		render(MetricCellTooltip, {
			props: {
				row,
				metric: 'QUALITY',
				aggregator: 'AVG',
				cell,
				scope: 'EVERYONE',
				anchorRect: makeRect(),
				pinned: true,
				onEnter: vi.fn(),
				onLeave: vi.fn(),
				onClose: vi.fn(),
				onDrillDown,
			},
		});

		const dialog = screen.getByRole('dialog', { name: 'Quality details' });
		expect(dialog).toHaveTextContent('Average');
		expect(dialog).toHaveTextContent('7.4');
		expect(dialog).toHaveTextContent('Median');
		expect(dialog).toHaveTextContent('7.5');
		expect(dialog).toHaveTextContent('Count');
		expect(dialog).toHaveTextContent('2');
		expect(dialog).toHaveTextContent('Minimum');
		expect(dialog).toHaveTextContent('2.0');
		expect(dialog).toHaveTextContent('Maximum');
		expect(dialog).toHaveTextContent('9.5');
		expect(dialog).toHaveTextContent('Std dev');
		expect(dialog).toHaveTextContent('±2.70');
		expect(dialog).toHaveTextContent('Mine');
		expect(dialog).toHaveTextContent('8.5');
		expect(dialog).toHaveTextContent('Contested — high spread across ratings');
		expect(dialog).toHaveTextContent('Small sample (fewer than 3 contributors)');

		await fireEvent.click(within(dialog).getByRole('button', { name: 'See perspectives →' }));
		expect(onDrillDown).toHaveBeenCalledTimes(1);
	});
});

describe('ContentMetricsCards', () => {
	it('places the sorted metric first among top 3 tiles and opens bottom sheet with actions on tap', async () => {
		const onSortByMetric = vi.fn();
		const onChangeAggregator = vi.fn();
		const onDrillDown = vi.fn();
		const row = makeContentRow();

		render(ContentMetricsCards, {
			props: {
				rows: [row],
				cols: ['QUALITY', 'AGREEMENT', 'IMPORTANCE', 'CONFIDENCE'],
				aggs: {},
				scope: 'EVERYONE',
				sort: 'CONFIDENCE',
				onSortByMetric,
				onChangeAggregator,
				onOpenDetails: vi.fn(),
				onDrillDown,
				onOpenPerspective: vi.fn(),
			},
		});

		const card = screen.getByRole('article');
		const tileButtons = within(card)
			.getAllByRole('button')
			.filter((btn) =>
				['Confidence', 'Quality', 'Agreement', 'Importance'].some((label) => btn.textContent?.includes(label)),
			);
		expect(tileButtons).toHaveLength(3);
		expect(tileButtons[0].textContent).toContain('Confidence');
		expect(tileButtons[1].textContent).toContain('Quality');
		expect(tileButtons[2].textContent).toContain('Agreement');

		await fireEvent.click(tileButtons[0]);
		const sheet = screen.getByRole('dialog', { name: 'Confidence details' });
		expect(within(sheet).getByText('Change measure')).toBeInTheDocument();
		expect(within(sheet).getByRole('button', { name: 'Sort by this' })).toBeInTheDocument();
		expect(within(sheet).getByRole('button', { name: 'See perspectives →' })).toBeInTheDocument();

		await fireEvent.click(within(sheet).getByRole('button', { name: 'Median' }));
		expect(onChangeAggregator).toHaveBeenCalledWith('CONFIDENCE', 'MEDIAN');

		await fireEvent.click(within(sheet).getByRole('button', { name: 'Sort by this' }));
		expect(onSortByMetric).toHaveBeenCalledWith('CONFIDENCE');

		await fireEvent.click(tileButtons[1]);
		const reopened = screen.getByRole('dialog', { name: 'Quality details' });
		await fireEvent.click(within(reopened).getByRole('button', { name: 'See perspectives →' }));
		expect(onDrillDown).toHaveBeenCalledWith(expect.objectContaining({ contributors: 6 }));
	});
});

describe('PerspectivesListCards', () => {
	it('renders Charter excerpt, you pill, Private badge, ratings strip, and opens perspective on click', async () => {
		const onOpenDetails = vi.fn();
		const onOpenPerspective = vi.fn();
		const row = makePerspectiveRow();

		render(PerspectivesListCards, {
			props: {
				rows: [row],
				currentUserId: 7,
				extraMetrics: ['CLARITY'],
				onOpenDetails,
				onOpenPerspective,
			},
		});

		const list = screen.getByTestId('perspectives-card-list');
		const card = list.firstElementChild as HTMLElement;
		const excerpt = card.querySelector('p');
		expect(excerpt).not.toBeNull();
		expect(excerpt?.classList.contains('font-serif')).toBe(true);
		expect(excerpt?.classList.contains('font-slot-cell')).toBe(true);
		expect(excerpt?.textContent).toBe('A playful meditation on self-reference.');

		expect(within(card).getByText('you')).toBeInTheDocument();
		expect(within(card).getByText('Private')).toBeInTheDocument();
		expect(card).toHaveTextContent('Quality');
		expect(card).toHaveTextContent('9.0');
		expect(card).toHaveTextContent('Agreement');
		expect(card).toHaveTextContent('8.0');
		expect(card).toHaveTextContent('Importance');
		expect(card).toHaveTextContent('8.5');
		expect(card).toHaveTextContent('Confidence');
		expect(card).toHaveTextContent('7.0');

		await fireEvent.click(card);
		expect(onOpenPerspective).toHaveBeenCalledTimes(1);
		expect(onOpenPerspective).toHaveBeenCalledWith(row);
	});
});
