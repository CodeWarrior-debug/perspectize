import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/svelte';
import ColumnPickerDialog from '#lib/components/ColumnPickerDialog.svelte';
import { DATA_COLUMNS, INTERNAL_COLUMNS } from '#lib/utils/libraryColumns/index.js';
import { warmUpRender } from '../helpers/warmUp';

const GROUPS = [{ legend: 'Columns', columns: DATA_COLUMNS }];
const ADMIN_GROUPS = [...GROUPS, { legend: 'Internal', columns: INTERNAL_COLUMNS }];
const COMMITTED = { tags: true, views: false, likes: true };
const DEFAULTS = { tags: false, views: true, likes: true };

// Pay the component's first-render cost before any test, not inside the first
// one: under full-suite load it alone can pass the 5 s testTimeout (#728).
warmUpRender(ColumnPickerDialog, { open: true, groups: GROUPS, onCommit: () => {} });

function renderDialog(props: Record<string, unknown> = {}) {
	const onCommit = vi.fn();
	const result = render(ColumnPickerDialog, {
		props: { open: true, groups: GROUPS, committed: COMMITTED, defaults: DEFAULTS, onCommit, ...props },
	});
	return { onCommit, ...result };
}

const box = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const dialogGone = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

describe('ColumnPickerDialog', () => {
	// bits-ui's Dialog schedules a body scroll-lock cleanup ~24ms after unmount.
	// Unmount here and let that timer fire while `document` still exists, so it
	// doesn't leak into a later test file's teardown as `document is not defined`.
	afterEach(async () => {
		cleanup();
		await new Promise((r) => setTimeout(r, 50));
	});

	describe('groups', () => {
		it('renders a checkbox row for every column of each group, under its legend', () => {
			renderDialog({ groups: ADMIN_GROUPS });
			expect(screen.getByText('Internal')).toBeTruthy();
			for (const col of [...DATA_COLUMNS, ...INTERNAL_COLUMNS]) {
				// Labels are not unique: Book's Author and Webpage's Author are both "Author".
				expect(screen.getAllByLabelText(col.label).length).toBeGreaterThan(0);
			}
		});

		it('shows only the groups it is given', () => {
			renderDialog();
			expect(screen.queryByText('Internal')).toBeNull();
			expect(screen.queryByLabelText('Content ID')).toBeNull();
		});
	});

	describe('draft while open', () => {
		it('starts from the committed layout', () => {
			renderDialog();
			expect(box('Tags').checked).toBe(true);
			expect(box('Views').checked).toBe(false);
		});

		it('ticking shows the draft and commits nothing while the dialog is open', async () => {
			const { onCommit } = renderDialog();
			await fireEvent.click(box('Views'));
			await fireEvent.click(box('Tags'));
			expect(box('Views').checked).toBe(true);
			expect(box('Tags').checked).toBe(false);
			expect(onCommit).not.toHaveBeenCalled();
		});
	});

	describe('closing commits the draft', () => {
		const expected = { layout: { ...COMMITTED, views: true }, charts: {} };

		it('Done closes the dialog and commits once', async () => {
			const { onCommit } = renderDialog();
			await fireEvent.click(box('Views'));
			await fireEvent.click(screen.getByRole('button', { name: 'Done' }));
			await dialogGone();
			expect(onCommit).toHaveBeenCalledOnce();
			expect(onCommit).toHaveBeenCalledWith(expected);
		});

		it('Escape closes the dialog and commits once', async () => {
			const { onCommit } = renderDialog();
			await fireEvent.click(box('Views'));
			await fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
			await dialogGone();
			expect(onCommit).toHaveBeenCalledOnce();
			expect(onCommit).toHaveBeenCalledWith(expected);
		});

		it('the × button closes the dialog and commits once', async () => {
			const { onCommit } = renderDialog();
			await fireEvent.click(box('Views'));
			await fireEvent.click(screen.getByRole('button', { name: 'Close' }));
			await dialogGone();
			expect(onCommit).toHaveBeenCalledOnce();
			expect(onCommit).toHaveBeenCalledWith(expected);
		});

		it('an outside click closes the dialog and commits once', async () => {
			const { onCommit } = renderDialog();
			await fireEvent.click(box('Views'));
			// bits-ui debounces outside-interaction handling; let it settle after open.
			await new Promise((r) => setTimeout(r, 50));
			const outside = document.createElement('div');
			document.body.appendChild(outside);
			await fireEvent.pointerDown(outside, { button: 0, pointerType: 'mouse', clientX: 5, clientY: 5 });
			await fireEvent.pointerUp(outside, { button: 0, pointerType: 'mouse', clientX: 5, clientY: 5 });
			await dialogGone();
			outside.remove();
			expect(onCommit).toHaveBeenCalledOnce();
			expect(onCommit).toHaveBeenCalledWith(expected);
		});

		it('reopened while still mounted, starts a fresh draft from the new committed layout and commits again on close', async () => {
			const { onCommit, rerender } = renderDialog();
			await fireEvent.click(box('Views'));
			await fireEvent.click(screen.getByRole('button', { name: 'Done' }));
			await dialogGone();
			expect(onCommit).toHaveBeenCalledOnce();

			const next = { tags: false, views: true, likes: false };
			await rerender({ open: false });
			await rerender({ open: true, committed: next });
			expect(box('Tags').checked).toBe(false);
			expect(box('Views').checked).toBe(true);
			expect(box('Likes').checked).toBe(false);

			await fireEvent.click(box('Likes'));
			await fireEvent.click(screen.getByRole('button', { name: 'Done' }));
			await dialogGone();
			expect(onCommit).toHaveBeenCalledTimes(2);
			expect(onCommit).toHaveBeenLastCalledWith({ layout: { ...next, likes: true }, charts: {} });
		});

		it('does not commit an untouched draft after the responsive layout changes', async () => {
			const { onCommit, rerender } = renderDialog();
			await rerender({ committed: DEFAULTS, defaults: DEFAULTS });
			expect(box('Tags').checked).toBe(true);
			await fireEvent.click(screen.getByRole('button', { name: 'Done' }));
			await dialogGone();
			expect(onCommit).not.toHaveBeenCalled();
		});

		it('closing with no change commits nothing', async () => {
			const { onCommit } = renderDialog();
			await fireEvent.click(box('Views'));
			await fireEvent.click(box('Views'));
			await fireEvent.click(screen.getByRole('button', { name: 'Done' }));
			await dialogGone();
			expect(onCommit).not.toHaveBeenCalled();
		});
	});

	describe('hint and reset', () => {
		it('default view: says changes apply on close and offers no reset', () => {
			renderDialog({ customLayout: false });
			expect(screen.getByTestId('layout-hint').textContent?.trim()).toBe(
				'Showing the default columns for this view. Changes apply when you close this panel.',
			);
			expect(screen.queryByRole('button', { name: /reset to default columns/i })).toBeNull();
		});

		it('custom view: says the setup is saved and offers a reset', () => {
			renderDialog({ customLayout: true });
			expect(screen.getByTestId('layout-hint').textContent?.trim()).toBe(
				'Your custom columns for this view are saved.',
			);
			expect(screen.getByRole('button', { name: /reset to default columns/i })).toBeTruthy();
		});

		it('Reset sets the draft to the defaults without committing, and closing clears the layout', async () => {
			const { onCommit } = renderDialog({ customLayout: true });
			await fireEvent.click(screen.getByRole('button', { name: /reset to default columns/i }));
			expect(box('Tags').checked).toBe(false);
			expect(box('Views').checked).toBe(true);
			expect(onCommit).not.toHaveBeenCalled();
			// The hint now describes what closing will do.
			expect(screen.getByTestId('layout-hint').textContent).toMatch(/default columns/);
			expect(screen.queryByRole('button', { name: /reset to default columns/i })).toBeNull();
			await fireEvent.click(screen.getByRole('button', { name: 'Done' }));
			await dialogGone();
			expect(onCommit).toHaveBeenCalledExactlyOnceWith({ layout: null, charts: {} });
		});

		it('a tick after Reset keeps the default hint: nothing is saved until the panel closes', async () => {
			const { onCommit } = renderDialog({ customLayout: true });
			await fireEvent.click(screen.getByRole('button', { name: /reset to default columns/i }));
			await fireEvent.click(box('Tags'));
			expect(screen.getByTestId('layout-hint').textContent?.trim()).toBe(
				'Showing the default columns for this view. Changes apply when you close this panel.',
			);
			expect(screen.queryByRole('button', { name: /reset to default columns/i })).toBeNull();
			await fireEvent.click(screen.getByRole('button', { name: 'Done' }));
			await dialogGone();
			// The defaults plus the tick are saved as a custom layout.
			expect(onCommit).toHaveBeenCalledExactlyOnceWith({ layout: { ...DEFAULTS, tags: true }, charts: {} });
		});

		it('reopened after a Reset, a custom view says the setup is saved again', async () => {
			const { rerender } = renderDialog({ customLayout: true });
			await fireEvent.click(screen.getByRole('button', { name: /reset to default columns/i }));
			await fireEvent.click(box('Tags'));
			await fireEvent.click(screen.getByRole('button', { name: 'Done' }));
			await dialogGone();

			await rerender({ open: false });
			await rerender({ open: true, committed: { ...DEFAULTS, tags: true }, customLayout: true });
			expect(screen.getByTestId('layout-hint').textContent?.trim()).toBe(
				'Your custom columns for this view are saved.',
			);
			expect(screen.getByRole('button', { name: /reset to default columns/i })).toBeTruthy();
		});
	});

	describe('chart switch', () => {
		it("offers a switch only for the chart columns, reflecting each one's state", () => {
			renderDialog({ chartColumns: ['views', 'likes'], chartFlags: { views: true } });
			expect(screen.getByRole('switch', { name: 'Views chart' }).getAttribute('aria-checked')).toBe('true');
			expect(screen.getByRole('switch', { name: 'Likes chart' }).getAttribute('aria-checked')).toBe('false');
			expect(screen.queryByRole('switch', { name: 'Tags chart' })).toBeNull();
		});

		it('shows no switches when no column offers a chart', () => {
			renderDialog();
			expect(screen.queryAllByRole('switch')).toHaveLength(0);
		});

		it('is a draft: flips on screen and commits the chart flags only on close', async () => {
			const { onCommit } = renderDialog({
				customLayout: true,
				chartColumns: ['views', 'likes'],
				chartFlags: { views: true },
			});
			await fireEvent.click(screen.getByRole('switch', { name: 'Views chart' }));
			await fireEvent.click(screen.getByRole('switch', { name: 'Likes chart' }));
			expect(screen.getByRole('switch', { name: 'Views chart' }).getAttribute('aria-checked')).toBe('false');
			expect(screen.getByRole('switch', { name: 'Likes chart' }).getAttribute('aria-checked')).toBe('true');
			expect(onCommit).not.toHaveBeenCalled();
			await fireEvent.click(screen.getByRole('button', { name: 'Done' }));
			await dialogGone();
			expect(onCommit).toHaveBeenCalledExactlyOnceWith({
				charts: { views: false, likes: true },
			});
		});
	});
});
