import { describe, it, expect, vi } from 'vitest';
import { tick } from 'svelte';
import { render, screen, fireEvent } from '@testing-library/svelte';
import PerspectiveRatingsPanel from '#lib/components/PerspectiveRatingsPanel.svelte';
import { warmUpRender } from '../helpers/warmUp';

// jsdom does not implement scrollIntoView, and the panel scrolls a just-added field into view.
Element.prototype.scrollIntoView = vi.fn();

const ADD_FIELD_PLACEHOLDER = 'Add a field — e.g. clarity';

interface PanelOptions {
	activeFields?: string[];
	readOnly?: boolean;
	like?: 'THUMBS_UP' | 'THUMBS_DOWN' | null;
}

// The first render of a component costs seconds under full-suite load (#728).
warmUpRender(PerspectiveRatingsPanel, {
	like: null,
	activeFields: [],
	readOnly: false,
	getFieldValue: () => null,
	setFieldValue: () => {},
	addField: () => {},
	removeField: () => {},
	onLike: () => {},
});

function renderPanel({ activeFields = ['quality', 'clarity'], readOnly = false, like = null }: PanelOptions = {}) {
	const onLike = vi.fn();
	const setFieldValue = vi.fn();
	const addField = vi.fn();
	const removeField = vi.fn();

	const { rerender } = render(PerspectiveRatingsPanel, {
		props: {
			like,
			activeFields,
			readOnly,
			// "quality" comes in with a stored value, so stepping it up has somewhere to start.
			getFieldValue: (key: string) => (key === 'quality' ? 6000 : null),
			setFieldValue,
			addField,
			removeField,
			onLike,
		},
	});

	return { rerender, onLike, setFieldValue, addField, removeField };
}

describe('PerspectiveRatingsPanel', () => {
	it('renders the Overall thumbs, one rating row per active field, and the add-field search', () => {
		renderPanel();

		expect(screen.getByText('Overall')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Thumbs up' })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Thumbs down' })).toBeInTheDocument();

		expect(screen.getByLabelText('Quality rating')).toBeInTheDocument();
		expect(screen.getByLabelText('Clarity rating')).toBeInTheDocument();
		expect(screen.getByText('Quality')).toBeInTheDocument();
		expect(screen.getByText('Clarity')).toBeInTheDocument();

		expect(screen.getByPlaceholderText(ADD_FIELD_PLACEHOLDER)).toBeInTheDocument();
	});

	it('goes read-only: no add-field search, and the thumbs cannot be pressed', () => {
		renderPanel({ readOnly: true });

		expect(screen.queryByPlaceholderText(ADD_FIELD_PLACEHOLDER)).toBeNull();
		expect(screen.getByRole('button', { name: 'Thumbs up' })).toBeDisabled();
		expect(screen.getByRole('button', { name: 'Thumbs down' })).toBeDisabled();
	});

	it('reports a thumb press to its owner with the value pressed', async () => {
		const { onLike } = renderPanel();

		await fireEvent.click(screen.getByRole('button', { name: 'Thumbs down' }));

		expect(onLike).toHaveBeenCalledTimes(1);
		expect(onLike).toHaveBeenCalledWith('THUMBS_DOWN');
	});

	it('steps a rating up through its own chevron and reports the higher value for that field', async () => {
		const { setFieldValue } = renderPanel();

		const increase = screen.getByLabelText('Increase Quality');
		await fireEvent.mouseDown(increase);
		await fireEvent.mouseUp(increase);

		expect(setFieldValue).toHaveBeenCalledTimes(1);
		expect(setFieldValue.mock.calls[0][0]).toBe('quality');
		expect(setFieldValue.mock.calls[0][1]).toBeGreaterThan(6000);
	});

	it('removes a field through the remove button on its own row', async () => {
		const { removeField } = renderPanel();

		await fireEvent.click(screen.getByRole('button', { name: 'Remove Quality' }));

		expect(removeField).toHaveBeenCalledTimes(1);
		expect(removeField).toHaveBeenCalledWith('quality');
	});

	it('scrolls a field that was just added into view, and scrolls nothing on mount', async () => {
		const scrollIntoView = vi.mocked(Element.prototype.scrollIntoView);
		scrollIntoView.mockClear();

		const { rerender } = renderPanel({ activeFields: ['quality'] });
		// Let any mount-time scroll reach scrollIntoView before asserting it never did.
		await tick();
		await Promise.resolve();
		expect(scrollIntoView).not.toHaveBeenCalled();

		await rerender({ activeFields: ['quality', 'clarity'] });
		await vi.waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(1));

		expect((scrollIntoView.mock.contexts[0] as HTMLElement).textContent).toContain('Clarity');
	});
});
