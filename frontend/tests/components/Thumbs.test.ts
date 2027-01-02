import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import Thumbs from '#lib/components/Thumbs.svelte';

function fills(value: 'THUMBS_UP' | 'THUMBS_DOWN' | null) {
	render(Thumbs, { props: { value, onChange: () => {} } });
	const down = screen.getByRole('button', { name: 'Thumbs down' }).querySelector('svg')!;
	const up = screen.getByRole('button', { name: 'Thumbs up' }).querySelector('svg')!;
	return { down, up };
}

describe('Thumbs colours', () => {
	it('with no vote, both icons are outlined in the muted text token', () => {
		const { down, up } = fills(null);
		for (const svg of [down, up]) {
			expect(svg.getAttribute('fill')).toBe('none');
			expect(svg.getAttribute('stroke')).toBe('var(--color-muted-foreground)');
		}
	});

	it('thumbs up fills in the positive rating token', () => {
		const { down, up } = fills('THUMBS_UP');
		expect(up.getAttribute('fill')).toBe('var(--color-rating-positive)');
		expect(up.getAttribute('stroke')).toBe('var(--color-rating-positive)');
		expect(down.getAttribute('fill')).toBe('none');
	});

	it('thumbs down fills in the negative rating token', () => {
		const { down, up } = fills('THUMBS_DOWN');
		expect(down.getAttribute('fill')).toBe('var(--color-rating-negative)');
		expect(down.getAttribute('stroke')).toBe('var(--color-rating-negative)');
		expect(up.getAttribute('fill')).toBe('none');
	});
});
