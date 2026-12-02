import { describe, it, expect } from 'vitest';
import { libraryEmptyState } from '#lib/components/library/libraryEmptyState.js';

const settled = { loading: false, isError: false, displayedCount: 0, hasActiveFilters: false };

describe('libraryEmptyState', () => {
	it('is hidden while the list is still loading, so the empty copy does not flash', () => {
		expect(libraryEmptyState({ ...settled, loading: true, hasActiveFilters: true })).toBe('hidden');
	});

	it('is hidden on a failed load, which has its own error state', () => {
		expect(libraryEmptyState({ ...settled, isError: true, hasActiveFilters: true })).toBe('hidden');
	});

	it('is hidden when at least one row is displayed, even under an active filter', () => {
		expect(libraryEmptyState({ ...settled, displayedCount: 3, hasActiveFilters: true })).toBe('hidden');
	});

	it('is "filtered" when the displayed rows are empty and a filter is active', () => {
		expect(libraryEmptyState({ ...settled, hasActiveFilters: true })).toBe('filtered');
	});

	it('is "empty" when the displayed rows are empty and no filter is active', () => {
		expect(libraryEmptyState(settled)).toBe('empty');
	});
});
