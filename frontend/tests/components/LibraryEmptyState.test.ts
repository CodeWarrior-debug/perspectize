import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/svelte';
import LibraryEmptyState from '#lib/components/library/LibraryEmptyState.svelte';

const settled = { loading: false, isError: false, displayedCount: 0, hasActiveFilters: false, onClearFilters: vi.fn() };

describe('LibraryEmptyState', () => {
	it('renders nothing while the list is loading (hidden)', () => {
		const { container } = render(LibraryEmptyState, { props: { ...settled, loading: true, hasActiveFilters: true } });
		expect(container.textContent?.trim()).toBe('');
	});

	it('renders nothing on a failed load, which has its own error state (hidden)', () => {
		const { container } = render(LibraryEmptyState, { props: { ...settled, isError: true, hasActiveFilters: true } });
		expect(container.textContent?.trim()).toBe('');
	});

	it('renders nothing while rows are displayed (hidden)', () => {
		const { container } = render(LibraryEmptyState, {
			props: { ...settled, displayedCount: 2, hasActiveFilters: true },
		});
		expect(container.textContent?.trim()).toBe('');
	});

	it('shows the filter message and a Clear filters button when filters match no rows (filtered)', async () => {
		const onClearFilters = vi.fn();
		render(LibraryEmptyState, { props: { ...settled, hasActiveFilters: true, onClearFilters } });
		expect(screen.getByText('No results match your filters')).toBeTruthy();
		expect(screen.getByText('Try adjusting or clearing your filters')).toBeTruthy();
		expect(screen.queryByText('No content yet')).toBeNull();

		await fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
		expect(onClearFilters).toHaveBeenCalledOnce();
	});

	it('shows "No content yet" with no filter message or button when the library is empty (empty)', () => {
		render(LibraryEmptyState, { props: settled });
		expect(screen.getByText('No content yet')).toBeTruthy();
		expect(screen.queryByText('No results match your filters')).toBeNull();
		expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();
	});
});
