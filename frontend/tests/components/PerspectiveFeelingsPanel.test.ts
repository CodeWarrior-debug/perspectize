import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/svelte';
import PerspectiveFeelingsPanel from '#lib/components/PerspectiveFeelingsPanel.svelte';
import { FEEL_WHEEL } from '#lib/data/feelings.js';
import { warmUpRender } from '../helpers/warmUp';

const HINT = 'Pick what it left you feeling — up to 10.';
const SAVED = [{ emoji: '🥰', label: 'Love', intensity: 5000, note: null }];

// The first render of a component costs seconds under full-suite load (#728).
warmUpRender(PerspectiveFeelingsPanel, { feelings: [], readOnly: false });

describe('PerspectiveFeelingsPanel', () => {
	it('mounts the feel wheel inside its panel', () => {
		render(PerspectiveFeelingsPanel, { props: { feelings: [], readOnly: false } });

		const panel = screen.getByTestId('feelings-panel');
		expect(within(panel).getByPlaceholderText(/Search more feelings/)).toBeInTheDocument();
		expect(within(panel).getByRole('button', { name: 'Love' })).toBeInTheDocument();
		expect(within(panel).getAllByRole('button', { pressed: false })).toHaveLength(FEEL_WHEEL.length);
	});

	it('hints what the wheel is for while nothing is picked, and drops the hint once a feeling is saved', async () => {
		const { rerender } = render(PerspectiveFeelingsPanel, { props: { feelings: [], readOnly: false } });
		expect(screen.getByText(HINT)).toBeInTheDocument();

		await rerender({ feelings: SAVED, readOnly: false });

		expect(screen.queryByText(HINT)).toBeNull();
	});

	it('shows no hint on a read-only perspective', () => {
		render(PerspectiveFeelingsPanel, { props: { feelings: [], readOnly: true } });

		expect(screen.queryByText(HINT)).toBeNull();
	});

	it('renders a saved feeling with its remove button', () => {
		render(PerspectiveFeelingsPanel, { props: { feelings: SAVED, readOnly: false } });

		expect(screen.getByRole('button', { name: 'Remove Love' })).toBeInTheDocument();
	});
});
