import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import SearchScopePicker from '#lib/components/SearchScopePicker.svelte';
import { buildContentMetricsArgs } from '#lib/components/perspectives/metricCellRenderers.js';
import { buildTypeColumn, typesFromFilterModel } from '#lib/components/perspectives/typeColumn.js';
import {
	DEFAULT_PERSPECTIVES_URL_STATE,
	breakoutTypes,
	parsePerspectivesUrl,
	serializePerspectivesUrl,
	typeFilters,
} from '#lib/utils/perspectivesMetrics/urlState.js';

const cursor = { after: null, before: null };

describe('type filter in the URL', () => {
	it('starts on YouTube and leaves the default out of the URL', () => {
		const state = parsePerspectivesUrl('');
		expect(state.types).toEqual(['YOUTUBE_VIDEO']);
		expect(serializePerspectivesUrl(state)).toBe('/perspectives');
	});

	it('remembers a cleared filter', () => {
		const url = serializePerspectivesUrl({ ...DEFAULT_PERSPECTIVES_URL_STATE, types: [] });
		expect(url).toBe('/perspectives?types=all');
		expect(parsePerspectivesUrl(url).types).toEqual([]);
	});

	it('round-trips a picked type', () => {
		const url = serializePerspectivesUrl({ ...DEFAULT_PERSPECTIVES_URL_STATE, types: ['MOVIE'] });
		expect(parsePerspectivesUrl(url).types).toEqual(['MOVIE']);
	});

	it('gives the Library pills lowercase values', () => {
		expect(typeFilters(['MOVIE', 'BOOK'])).toEqual({ type: 'movie,book' });
		expect(typeFilters([])).toEqual({});
	});

	it('drops the type filter while one item’s perspectives are shown', () => {
		expect(breakoutTypes({ types: ['YOUTUBE_VIDEO'], contentId: '7' })).toBeUndefined();
		expect(breakoutTypes({ types: ['MOVIE'], contentId: null })).toEqual(['MOVIE']);
		expect(breakoutTypes({ types: [], contentId: null })).toBeUndefined();
	});
});

describe('rollup search scopes', () => {
	it('searches the Library’s fields, not only titles', () => {
		const args = buildContentMetricsArgs({ ...DEFAULT_PERSPECTIVES_URL_STATE, q: 'grace' }, cursor, 25);
		expect(args.filter?.searchFields).toEqual(['TITLE', 'DESCRIPTION', 'CHANNEL_TITLE', 'TAGS']);
	});

	it('sends the picked fields', () => {
		const state = parsePerspectivesUrl('?q=grace&qf=channel');
		expect(buildContentMetricsArgs(state, cursor, 25).filter?.searchFields).toEqual(['CHANNEL_TITLE']);
		expect(serializePerspectivesUrl(state)).toContain('qf=channel');
	});

	it('offers cast and director while the filter includes movies', () => {
		const state = parsePerspectivesUrl('?q=grace&types=MOVIE');
		expect(buildContentMetricsArgs(state, cursor, 25).filter?.searchFields).toContain('CAST');
	});

	it('lets one field be picked but never none', async () => {
		const onChange = vi.fn();
		render(SearchScopePicker, { props: { selected: ['title'], available: ['title', 'desc'], onChange } });
		await fireEvent.click(screen.getByRole('button', { name: /Choose which fields to search/ }));
		await fireEvent.click(screen.getByRole('checkbox', { name: 'Title' }));
		expect(onChange).not.toHaveBeenCalled();
		await fireEvent.click(screen.getByRole('checkbox', { name: 'Description' }));
		expect(onChange).toHaveBeenCalledWith(['title', 'desc']);
	});
});

describe('type column', () => {
	it('reads the type from the row’s content and leaves filtering to the server', () => {
		const column = buildTypeColumn((row: { content: { contentType: string } }) => row.content.contentType);
		const value = (column.valueGetter as (p: unknown) => string)({ data: { content: { contentType: 'MOVIE' } } });
		expect(value.toLowerCase()).toContain('movie');
		const Filter = column.filter as new () => { doesFilterPass: (p: unknown) => boolean };
		expect(new Filter().doesFilterPass({ data: {} })).toBe(true);
	});

	it('turns the filter model into URL types', () => {
		expect(typesFromFilterModel({ type: { filterType: 'set', values: ['movie', 'book'] } })).toEqual(['MOVIE', 'BOOK']);
		expect(typesFromFilterModel({})).toEqual([]);
	});
});
