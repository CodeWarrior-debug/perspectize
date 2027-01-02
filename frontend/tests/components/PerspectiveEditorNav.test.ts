import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/svelte';
import PerspectiveEditorNav, { type NavSection } from '#lib/components/PerspectiveEditorNav.svelte';
import { warmUpRender } from '../helpers/warmUp';

const SECTIONS: NavSection[] = [
	{ key: 'ratings', label: 'Ratings', status: '6 rated', empty: false },
	{ key: 'feelings', label: 'Feelings', status: '3 picked', empty: false },
	{ key: 'review', label: 'Review', status: '187 chars', empty: false },
	{ key: 'sharing', label: 'Sharing', status: 'Private', empty: true },
];

// The first render of a component costs seconds under full-suite load (#728).
warmUpRender(PerspectiveEditorNav, {
	sections: SECTIONS,
	current: 'ratings',
	onSelect: () => {},
	frame: 'desktop',
});

function renderNav(frame: 'desktop' | 'phone', current = 'ratings') {
	const onSelect = vi.fn();
	render(PerspectiveEditorNav, { props: { sections: SECTIONS, current, onSelect, frame } });
	return {
		onSelect,
		tab: (label: string) => screen.getByRole('tab', { name: new RegExp(`^${label}`) }),
	};
}

describe('PerspectiveEditorNav wiring', () => {
	it('renders one tab per section, each pointing at its panel, with the current one selected', () => {
		const { tab } = renderNav('desktop');

		expect(screen.getAllByRole('tab')).toHaveLength(4);
		expect(tab('Ratings')).toHaveAttribute('aria-selected', 'true');
		for (const label of ['Feelings', 'Review', 'Sharing']) {
			expect(tab(label)).toHaveAttribute('aria-selected', 'false');
		}

		expect(tab('Ratings')).toHaveAttribute('id', 'perspective-tab-ratings');
		expect(tab('Ratings')).toHaveAttribute('aria-controls', 'perspective-panel-ratings');
		expect(tab('Review')).toHaveAttribute('id', 'perspective-tab-review');
		expect(tab('Review')).toHaveAttribute('aria-controls', 'perspective-panel-review');
	});

	it('is a vertical tablist on the desktop rail', () => {
		renderNav('desktop');
		expect(screen.getByRole('tablist')).toHaveAttribute('aria-orientation', 'vertical');
	});

	it('is a horizontal tablist on a phone', () => {
		renderNav('phone');
		expect(screen.getByRole('tablist')).toHaveAttribute('aria-orientation', 'horizontal');
	});

	it('keeps only the current section in the tab order', () => {
		const { tab } = renderNav('desktop', 'review');

		const inTabOrder = screen.getAllByRole('tab').filter((el) => el.getAttribute('tabindex') === '0');
		expect(inTabOrder).toHaveLength(1);
		expect(inTabOrder[0]).toHaveAccessibleName(/^Review/);
		expect(tab('Ratings')).toHaveAttribute('tabindex', '-1');
	});
});

describe('PerspectiveEditorNav status', () => {
	it('shows what each section holds, and reads an empty section as an absence', () => {
		const { tab } = renderNav('desktop');

		expect(tab('Ratings')).toHaveTextContent('6 rated');
		expect(tab('Feelings')).toHaveTextContent('3 picked');
		expect(tab('Review')).toHaveTextContent('187 chars');
		expect(tab('Sharing')).toHaveTextContent('— nothing yet');
		expect(tab('Sharing')).not.toHaveTextContent('Private');
	});

	it('marks the current row with weight and a marker on the desktop rail, not colour alone', () => {
		const { tab } = renderNav('desktop', 'feelings');

		expect(tab('Feelings').querySelector('.font-semibold')).not.toBeNull();
		expect(tab('Feelings')).toHaveTextContent('▸');
		expect(tab('Ratings').querySelector('.font-semibold')).toBeNull();
		expect(tab('Ratings')).not.toHaveTextContent('▸');
	});

	it('marks the current row by weight on a phone, where the rail marker is not rendered', () => {
		const { tab } = renderNav('phone', 'feelings');

		expect(tab('Feelings').querySelector('.font-semibold')).not.toBeNull();
		expect(tab('Ratings').querySelector('.font-semibold')).toBeNull();
		expect(tab('Feelings')).not.toHaveTextContent('▸');
	});
});

describe('PerspectiveEditorNav keyboard on the desktop rail', () => {
	it('selects the next section with ArrowDown', async () => {
		const { onSelect, tab } = renderNav('desktop', 'ratings');

		await fireEvent.keyDown(tab('Ratings'), { key: 'ArrowDown' });

		expect(onSelect).toHaveBeenCalledTimes(1);
		expect(onSelect).toHaveBeenCalledWith('feelings');
	});

	it('wraps from the first section to the last with ArrowUp', async () => {
		const { onSelect, tab } = renderNav('desktop', 'ratings');

		await fireEvent.keyDown(tab('Ratings'), { key: 'ArrowUp' });

		expect(onSelect).toHaveBeenCalledTimes(1);
		expect(onSelect).toHaveBeenCalledWith('sharing');
	});

	it('jumps to the first section with Home', async () => {
		const { onSelect, tab } = renderNav('desktop', 'review');

		await fireEvent.keyDown(tab('Review'), { key: 'Home' });

		expect(onSelect).toHaveBeenCalledTimes(1);
		expect(onSelect).toHaveBeenCalledWith('ratings');
	});

	it('jumps to the last section with End', async () => {
		const { onSelect, tab } = renderNav('desktop', 'ratings');

		await fireEvent.keyDown(tab('Ratings'), { key: 'End' });

		expect(onSelect).toHaveBeenCalledTimes(1);
		expect(onSelect).toHaveBeenCalledWith('sharing');
	});

	it('ignores the horizontal arrows', async () => {
		const { onSelect, tab } = renderNav('desktop', 'ratings');

		await fireEvent.keyDown(tab('Ratings'), { key: 'ArrowRight' });

		expect(onSelect).not.toHaveBeenCalled();
	});
});

describe('PerspectiveEditorNav keyboard on a phone', () => {
	it('selects the next section with ArrowRight', async () => {
		const { onSelect, tab } = renderNav('phone', 'ratings');

		await fireEvent.keyDown(tab('Ratings'), { key: 'ArrowRight' });

		expect(onSelect).toHaveBeenCalledTimes(1);
		expect(onSelect).toHaveBeenCalledWith('feelings');
	});

	it('selects the previous section with ArrowLeft', async () => {
		const { onSelect, tab } = renderNav('phone', 'review');

		await fireEvent.keyDown(tab('Review'), { key: 'ArrowLeft' });

		expect(onSelect).toHaveBeenCalledTimes(1);
		expect(onSelect).toHaveBeenCalledWith('feelings');
	});

	it('ignores the vertical arrows', async () => {
		const { onSelect, tab } = renderNav('phone', 'ratings');

		await fireEvent.keyDown(tab('Ratings'), { key: 'ArrowDown' });

		expect(onSelect).not.toHaveBeenCalled();
	});
});
