import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/svelte';
import RatingInput from '#lib/components/RatingInput.svelte';

function renderRatingInput(props?: { label?: string; value?: number | null; name?: string; readOnly?: boolean }) {
	const defaultProps = {
		label: 'Test Rating',
		value: null,
		name: 'test-rating',
		...props,
	};
	return render(RatingInput, { props: defaultProps });
}

describe('RatingInput component', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	describe('rendering', () => {
		it('renders without errors', () => {
			const { container } = renderRatingInput();
			expect(container).toBeTruthy();
		});

		it('displays the label text', () => {
			renderRatingInput({ label: 'Quality' });
			expect(screen.getByText('Quality')).toBeInTheDocument();
		});

		it('displays different label text correctly', () => {
			renderRatingInput({ label: 'Agreement' });
			expect(screen.getByText('Agreement')).toBeInTheDocument();
		});

		it('associates label with input via for attribute', () => {
			renderRatingInput({ label: 'Test', name: 'my-rating' });
			const label = screen.getByText('Test');
			expect(label.getAttribute('for')).toBe('my-rating');
		});
	});

	describe('unset state (no stored value)', () => {
		it('shows an empty box with an em dash placeholder, not a number', () => {
			renderRatingInput({ value: null });
			const input = screen.getByRole('spinbutton') as HTMLInputElement;
			expect(input.value).toBe('');
			expect(input.placeholder).toBe('—');
		});

		it('treats an undefined value the same as null', () => {
			renderRatingInput({ value: undefined });
			const input = screen.getByRole('spinbutton') as HTMLInputElement;
			expect(input.value).toBe('');
			expect(input.placeholder).toBe('—');
		});

		it('renders the placeholder in muted text, with the number colour muted too', () => {
			renderRatingInput({ value: null });
			const input = screen.getByRole('spinbutton') as HTMLInputElement;
			expect(input.style.color).toContain('--color-muted-foreground');
			expect(input.style.color).not.toContain('--color-primary');
			expect(input.className).toContain('placeholder:text-muted-foreground');
		});

		it('shows no clear button', () => {
			renderRatingInput({ value: null });
			expect(screen.queryByLabelText(/Clear/)).not.toBeInTheDocument();
		});

		it('does not become set on focus alone', async () => {
			renderRatingInput({ value: null });
			const input = screen.getByRole('spinbutton') as HTMLInputElement;
			await fireEvent.focus(input);
			expect(input.value).toBe('');
			expect(input.style.color).toContain('--color-muted-foreground');
			expect(screen.queryByLabelText(/Clear/)).not.toBeInTheDocument();
		});

		it('first increase press lands on 5.000 and sets the rating', async () => {
			renderRatingInput({ value: null });
			const increaseBtn = screen.getByLabelText('Increase Test Rating');
			await fireEvent.mouseDown(increaseBtn);
			await fireEvent.mouseUp(increaseBtn);
			const input = screen.getByRole('spinbutton') as HTMLInputElement;
			expect(input.value).toBe('5.000');
			expect(input.style.color).toContain('--color-primary');
		});

		it('first decrease press also lands on 5.000 rather than 4.750', async () => {
			renderRatingInput({ value: null });
			const decreaseBtn = screen.getByLabelText('Decrease Test Rating');
			await fireEvent.mouseDown(decreaseBtn);
			await fireEvent.mouseUp(decreaseBtn);
			expect((screen.getByRole('spinbutton') as HTMLInputElement).value).toBe('5.000');
		});

		it('ArrowUp from unset starts at 5.000 instead of the native 1.000', async () => {
			renderRatingInput({ value: null });
			const input = screen.getByRole('spinbutton') as HTMLInputElement;
			const event = new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true });
			input.dispatchEvent(event);
			expect(event.defaultPrevented).toBe(true);
			await vi.waitFor(() => expect(input.value).toBe('5.000'));
		});

		it('ArrowDown from unset also starts at 5.000', async () => {
			renderRatingInput({ value: null });
			const input = screen.getByRole('spinbutton') as HTMLInputElement;
			input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
			await vi.waitFor(() => expect(input.value).toBe('5.000'));
		});
	});

	describe('set state (stored value)', () => {
		it('displays initial non-null value correctly', () => {
			// value in storage units (0-10000), displays as 0-10 with 3 decimals
			renderRatingInput({ value: 7500 }); // 7.500
			const input = screen.getByDisplayValue('7.500') as HTMLInputElement;
			expect(input).toBeInTheDocument();
		});

		it('displays zero value correctly', () => {
			renderRatingInput({ value: 0 });
			const input = screen.getByDisplayValue('0.000') as HTMLInputElement;
			expect(input).toBeInTheDocument();
		});

		it('displays maximum value correctly', () => {
			renderRatingInput({ value: 10000 }); // 10.000
			const input = screen.getByDisplayValue('10.000') as HTMLInputElement;
			expect(input).toBeInTheDocument();
		});

		it('renders the value in primary colour', () => {
			renderRatingInput({ value: 5000 });
			const input = screen.getByRole('spinbutton') as HTMLInputElement;
			expect(input.style.color).toContain('--color-primary');
		});

		it('shows the clear button', () => {
			renderRatingInput({ value: 5000 });
			expect(screen.getByLabelText('Clear Test Rating rating')).toBeInTheDocument();
		});

		it('shows the clear button for zero value', () => {
			renderRatingInput({ value: 0 });
			expect(screen.getByLabelText(/Clear/)).toBeInTheDocument();
		});
	});

	describe('buttons and aria-labels', () => {
		it('renders decrease button with correct aria-label', () => {
			renderRatingInput({ label: 'Quality' });
			expect(screen.getByLabelText('Decrease Quality')).toBeInTheDocument();
		});

		it('renders increase button with correct aria-label', () => {
			renderRatingInput({ label: 'Quality' });
			expect(screen.getByLabelText('Increase Quality')).toBeInTheDocument();
		});

		it('decrease button aria-label uses correct label name', () => {
			renderRatingInput({ label: 'Agreement' });
			expect(screen.getByLabelText('Decrease Agreement')).toBeInTheDocument();
		});

		it('increase button aria-label uses correct label name', () => {
			renderRatingInput({ label: 'Confidence' });
			expect(screen.getByLabelText('Increase Confidence')).toBeInTheDocument();
		});
	});

	describe('input attributes', () => {
		it('has correct name attribute', () => {
			renderRatingInput({ name: 'my-rating' });
			const input = screen.getByRole('spinbutton') as HTMLInputElement;
			expect(input.name).toBe('my-rating');
		});

		it('has correct id attribute matching name', () => {
			renderRatingInput({ name: 'quality' });
			const input = screen.getByRole('spinbutton') as HTMLInputElement;
			expect(input.id).toBe('quality');
		});

		it('has spinbutton role', () => {
			renderRatingInput();
			expect(screen.getByRole('spinbutton')).toBeInTheDocument();
		});

		it('spinbutton has correct aria-label', () => {
			renderRatingInput({ label: 'Quality' });
			expect(screen.getByLabelText('Quality rating')).toBeInTheDocument();
		});

		it('input has type="number"', () => {
			renderRatingInput();
			const input = screen.getByRole('spinbutton') as HTMLInputElement;
			expect(input.type).toBe('number');
		});
	});

	describe('user interaction', () => {
		it('shows clear button after user clicks increase button', async () => {
			renderRatingInput({ value: null });
			const increaseBtn = screen.getByLabelText('Increase Test Rating');
			await fireEvent.mouseDown(increaseBtn);
			await fireEvent.mouseUp(increaseBtn);
			expect(screen.queryByLabelText(/Clear/)).toBeInTheDocument();
		});

		it('shows clear button after user clicks decrease button', async () => {
			renderRatingInput({ value: null });
			const decreaseBtn = screen.getByLabelText('Decrease Test Rating');
			await fireEvent.mouseDown(decreaseBtn);
			await fireEvent.mouseUp(decreaseBtn);
			expect(screen.queryByLabelText(/Clear/)).toBeInTheDocument();
		});

		it('shows clear button after user types in input', async () => {
			renderRatingInput({ value: null });
			const input = screen.getByRole('spinbutton') as HTMLInputElement;
			await fireEvent.change(input, { target: { value: '5' } });
			expect(screen.queryByLabelText(/Clear/)).toBeInTheDocument();
		});
	});

	describe('input value display', () => {
		it('input element has correct numeric attributes', () => {
			renderRatingInput();
			const input = screen.getByRole('spinbutton') as HTMLInputElement;
			expect(input.min).toBe('0');
			expect(input.max).toBe('10');
			expect(input.step).toBe('any');
		});

		it('input displays value with 3 decimal places', () => {
			renderRatingInput({ value: 7234 });
			const input = screen.getByRole('spinbutton') as HTMLInputElement;
			expect(input.value).toBe('7.234');
		});

		it('input displays 1.250 correctly', () => {
			renderRatingInput({ value: 1250 });
			const input = screen.getByRole('spinbutton') as HTMLInputElement;
			expect(input.value).toBe('1.250');
		});
	});

	describe('label association', () => {
		it('input id is used in label for attribute', () => {
			renderRatingInput({ name: 'test-input' });
			const label = screen.getByText('Test Rating');
			const input = screen.getByRole('spinbutton') as HTMLInputElement;
			expect(label.getAttribute('for')).toBe(input.id);
		});
	});

	describe('clear rating', () => {
		it('clear button returns to the unset placeholder', async () => {
			renderRatingInput({ value: 7500 });
			const clearBtn = screen.getByLabelText('Clear Test Rating rating');
			await fireEvent.click(clearBtn);
			const input = screen.getByRole('spinbutton') as HTMLInputElement;
			expect(input.value).toBe('');
			expect(input.placeholder).toBe('—');
			expect(input.style.color).toContain('--color-muted-foreground');
		});

		it('clear button hides itself after clearing', async () => {
			renderRatingInput({ value: 7500 });
			const clearBtn = screen.getByLabelText('Clear Test Rating rating');
			await fireEvent.click(clearBtn);
			expect(screen.queryByLabelText(/Clear/)).not.toBeInTheDocument();
		});
	});

	describe('input validation', () => {
		it('accepts valid input value', async () => {
			renderRatingInput({ value: null });
			const input = screen.getByRole('spinbutton') as HTMLInputElement;
			await fireEvent.change(input, { target: { value: '8.5' } });
			expect(input.value).toContain('8');
		});

		it('input has number type', () => {
			renderRatingInput();
			const input = screen.getByRole('spinbutton') as HTMLInputElement;
			expect(input.type).toBe('number');
		});
	});

	describe('rating slider', () => {
		it('exposes the bar as a slider carrying the stored value', () => {
			renderRatingInput({ value: 5000 });
			const slider = screen.getByRole('slider');
			expect(slider).toHaveAttribute('aria-valuemin', '0');
			expect(slider).toHaveAttribute('aria-valuemax', '10');
			expect(slider).toHaveAttribute('aria-valuenow', '5');
		});

		it('reports an unset rating as unset instead of inventing a number', () => {
			renderRatingInput({ value: null });
			const slider = screen.getByRole('slider');
			expect(slider).not.toHaveAttribute('aria-valuenow');
			expect(slider).toHaveAttribute('aria-valuetext', 'unset');
		});

		it('is clickable and carries a 24px hit area around its 4px track', () => {
			const { container } = renderRatingInput();
			const bar = container.querySelector('[role="slider"]') as HTMLElement;
			expect(bar.classList.contains('cursor-pointer')).toBe(true);
			expect(bar.className).toContain('h-6');
			expect(bar.querySelector('div')?.className).toContain('h-1');
		});

		it('steps, and jumps to the ends, from the keyboard', async () => {
			renderRatingInput({ value: null });
			const slider = screen.getByRole('slider');
			await fireEvent.keyDown(slider, { key: 'ArrowRight' });
			expect(slider).toHaveAttribute('aria-valuenow', '5');
			await fireEvent.keyDown(slider, { key: 'End' });
			expect(slider).toHaveAttribute('aria-valuenow', '10');
			await fireEvent.keyDown(slider, { key: 'ArrowLeft' });
			expect(slider).toHaveAttribute('aria-valuenow', '9.75');
			await fireEvent.keyDown(slider, { key: 'Home' });
			expect(slider).toHaveAttribute('aria-valuenow', '0');
		});

		it('is not in the tab order when read-only', () => {
			renderRatingInput({ value: 5000, readOnly: true });
			const slider = screen.getByRole('slider');
			expect(slider).toHaveAttribute('tabindex', '-1');
			expect(slider).toHaveAttribute('aria-disabled', 'true');
		});
	});

	describe('typed entry', () => {
		it('clamps an entry above 10 to 10.000 so the box never shows a value Save would reject', async () => {
			renderRatingInput({ value: null });
			const input = screen.getByRole('spinbutton') as HTMLInputElement;
			await fireEvent.change(input, { target: { value: '11' } });
			expect(input.value).toBe('10.000');
			expect(input.validity.valid).toBe(true);
		});

		it('re-syncs the box when the clamped value equals the stored one (10 typed over 11)', async () => {
			renderRatingInput({ value: 10000 });
			const input = screen.getByRole('spinbutton') as HTMLInputElement;
			await fireEvent.change(input, { target: { value: '11' } });
			expect(input.value).toBe('10.000');
		});

		it('clamps a negative entry to 0.000', async () => {
			renderRatingInput({ value: null });
			const input = screen.getByRole('spinbutton') as HTMLInputElement;
			await fireEvent.change(input, { target: { value: '-3' } });
			expect(input.value).toBe('0.000');
		});

		it('selects the whole number on focus so typing replaces it instead of editing it', async () => {
			const select = vi.spyOn(HTMLInputElement.prototype, 'select');
			renderRatingInput({ value: 8500 });
			const input = screen.getByRole('spinbutton');
			await fireEvent.focus(input);
			await vi.waitFor(() => expect(select).toHaveBeenCalled());
			select.mockRestore();
		});
	});
});
