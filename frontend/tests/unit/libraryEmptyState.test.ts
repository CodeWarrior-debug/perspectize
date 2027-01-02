import { describe, it, expect } from 'vitest';
import { libraryEmptyState } from '#lib/components/library/libraryEmptyState.js';

const settled = { loading: false, isError: false, displayedCount: 0, hasActiveFilters: false, hasSearch: false };

describe('libraryEmptyState', () => {
	it('is hidden while the list is still loading, so the empty copy does not flash', () => {
		expect(libraryEmptyState({ ...settled, loading: true, hasActiveFilters: true, hasSearch: true })).toBe('hidden');
	});

	it('is hidden on a failed load, which has its own error state', () => {
		expect(libraryEmptyState({ ...settled, isError: true, hasActiveFilters: true, hasSearch: true })).toBe('hidden');
	});

	it('is hidden when at least one row is displayed, even under an active filter or search', () => {
		expect(libraryEmptyState({ ...settled, displayedCount: 3, hasActiveFilters: true, hasSearch: true })).toBe(
			'hidden',
		);
	});

	it('is "filtered" when the displayed rows are empty and only a filter is active', () => {
		expect(libraryEmptyState({ ...settled, hasActiveFilters: true })).toBe('filtered');
	});

	it('is "search" when the displayed rows are empty and only search text is set', () => {
		expect(libraryEmptyState({ ...settled, hasSearch: true })).toBe('search');
	});

	it('is "searchAndFilters" when the displayed rows are empty and both a filter and search text are set', () => {
		expect(libraryEmptyState({ ...settled, hasActiveFilters: true, hasSearch: true })).toBe('searchAndFilters');
	});

	it('is "empty" when the displayed rows are empty and nothing is applied', () => {
		expect(libraryEmptyState(settled)).toBe('empty');
	});
});
